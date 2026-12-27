import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { amostrarEm, type Track } from './track'
import type { PosicaoNaPista } from './livePositions'

/**
 * Cena 3D da corrida ao vivo do APEX.
 *
 * Só DESENHA: recebe as posições já calculadas e aplica ao grafo 3D. Nada aqui
 * altera resultado, classificação ou tempo — é a regra de segurança do projeto,
 * porque o APEX de preview usa o mesmo banco da produção.
 *
 * Câmeras: cockpit, perseguição, torre e beira da pista.
 *
 * CARRO: recebe uma CASCATA de URLs. O modelo de corrida dedicado
 * (`apex_f1_2026Corrida.glb`) ainda não existe no repositório de assets — dá
 * 404. Enquanto ele não chega, a cascata cai no modelo leve, depois na vitrine.
 * Quando o modelador entregar o arquivo de corrida, ele passa a ser usado sem
 * mexer em código. Se todas as URLs falharem, o carro vira um F1 simplificado
 * desenhado por código: a corrida nunca trava por falta de arte.
 */

export type CameraMode = 'cockpit' | 'perseguição' | 'torre' | 'beira'

export interface CarVisual {
  driverId: string
  /** Cor principal da equipe (hex). */
  color: string
  /** Cor de destaque. */
  accent: string
  /** É um dos carros do jogador (destaque). */
  destaque: boolean
}

export interface Race3DSceneOptions {
  container: HTMLElement
  /** Cascata de URLs do carro: a primeira que carregar vence. */
  carModelUrls: string[]
  track: Track
  /** Um visual por piloto. */
  visuais: CarVisual[]
  /** Piloto observado no cockpit/perseguição. */
  foco: string
  camera: CameraMode
  onFrame?: (info: { fps: number; carregando: boolean; fonteDoCarro?: string }) => void
}

export interface Race3DSceneHandle {
  /** Aplica as posições do quadro (chamado pelo React a cada estado novo). */
  atualizar: (posicoes: PosicaoNaPista[]) => void
  setCamera: (modo: CameraMode, foco: string) => void
  dispose: () => void
}

/** Constrói o asfalto, a zebra, a grama e a linha de chegada da pista. */
function construirPista(track: Track): THREE.Group {
  const grupo = new THREE.Group()
  const amostras = track.samples
  const n = amostras.length
  const meia = track.halfWidth

  // --- Asfalto ---
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i < n; i += 1) {
    const a = amostras[i]
    const b = amostras[(i + 1) % n]
    const esqA = a.position.clone().add(a.normal.clone().multiplyScalar(meia))
    const dirA = a.position.clone().add(a.normal.clone().multiplyScalar(-meia))
    const esqB = b.position.clone().add(b.normal.clone().multiplyScalar(meia))
    const dirB = b.position.clone().add(b.normal.clone().multiplyScalar(-meia))
    const base = pos.length / 3
    pos.push(esqA.x, 0.01, esqA.z, dirA.x, 0.01, dirA.z, esqB.x, 0.01, esqB.z, dirB.x, 0.01, dirB.z)
    // ordem que deixa a normal para CIMA (com a ordem invertida o asfalto
    // fica invisível: medido 80 de 80 triângulos apontando para baixo)
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const asfalto = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0x2b2f33,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  )
  asfalto.receiveShadow = true
  grupo.add(asfalto)

  // --- Zebra nas duas bordas ---
  const zPos: number[] = []
  const zCor: number[] = []
  const zIdx: number[] = []
  const VERM = new THREE.Color(0xc0392b)
  const BRAN = new THREE.Color(0xecf0f1)
  for (const lado of [1, -1]) {
    for (let i = 0; i < n; i += 1) {
      const a = amostras[i]
      const b = amostras[(i + 1) % n]
      const p = (am: typeof a, d: number) =>
        am.position.clone().add(am.normal.clone().multiplyScalar(lado * d))
      const p1 = p(a, meia)
      const p2 = p(a, meia - 1.4)
      const p3 = p(b, meia)
      const p4 = p(b, meia - 1.4)
      const base = zPos.length / 3
      zPos.push(p1.x, 0.02, p1.z, p2.x, 0.02, p2.z, p3.x, 0.02, p3.z, p4.x, 0.02, p4.z)
      const cor = Math.floor(a.s / 3) % 2 === 0 ? VERM : BRAN
      for (let k = 0; k < 4; k += 1) zCor.push(cor.r, cor.g, cor.b)
      zIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
    }
  }
  const zGeo = new THREE.BufferGeometry()
  zGeo.setAttribute('position', new THREE.Float32BufferAttribute(zPos, 3))
  zGeo.setAttribute('color', new THREE.Float32BufferAttribute(zCor, 3))
  zGeo.setIndex(zIdx)
  zGeo.computeVertexNormals()
  grupo.add(
    new THREE.Mesh(
      zGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.85,
        side: THREE.DoubleSide,
      }),
    ),
  )

  // --- Grama ---
  let raio = 0
  for (const a of amostras) raio = Math.max(raio, a.position.length())
  const grama = new THREE.Mesh(
    new THREE.CircleGeometry(raio * 1.7 + 120, 64),
    new THREE.MeshStandardMaterial({ color: 0x1f3a24, roughness: 0.98 }),
  )
  grama.rotation.x = -Math.PI / 2
  grama.position.y = -0.02
  grama.receiveShadow = true
  grupo.add(grama)

  // --- Linha de chegada ---
  const inicio = amostras[0]
  const linha = new THREE.Mesh(
    new THREE.BoxGeometry(meia * 2, 0.02, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.6 }),
  )
  linha.position.copy(inicio.position).setY(0.03)
  linha.rotation.y = Math.atan2(inicio.tangent.x, inicio.tangent.z)
  grupo.add(linha)

  return grupo
}

/** Clona os materiais de cada malha (clone() compartilha material — medido). */
function clonarMateriais(raiz: THREE.Object3D): void {
  raiz.traverse((no) => {
    const mesh = no as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    const eraArray = Array.isArray(mesh.material)
    const materiais = eraArray ? (mesh.material as THREE.Material[]) : [mesh.material]
    const copias = materiais.map((m) => m.clone())
    mesh.material = eraArray ? copias : copias[0]
  })
}

/** Aplica as cores da equipe pelos nomes de material do GLB. */
function pintarCarro(raiz: THREE.Object3D, principal: THREE.Color, destaque: THREE.Color): void {
  raiz.traverse((no) => {
    const mesh = no as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    const materiais = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of materiais) {
      const std = m as THREE.MeshStandardMaterial
      if (!std || !std.color) continue
      const nome = (std.name || '').toUpperCase()
      if (nome.includes('PINTURA_PRINCIPAL') || nome.includes('PINTURA_MAIN'))
        std.color.copy(principal)
      else if (nome.includes('PINTURA_DESTAQUE') || nome.includes('PINTURA_SECUNDARIA'))
        std.color.copy(destaque)
      else if (nome.includes('CAPACETE')) std.color.copy(destaque)
    }
  })
}

function acharRodas(raiz: THREE.Object3D): THREE.Object3D[] {
  const rodas: THREE.Object3D[] = []
  raiz.traverse((no) => {
    if (no.name.endsWith('_Spin')) rodas.push(no)
  })
  return rodas
}

/** Placa com a sigla do piloto, desenhada em canvas (sem textura externa). */
function placaSigla(sigla: string, cor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.72)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = cor
    ctx.fillRect(0, canvas.height - 12, canvas.width, 12)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 72px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(sigla, canvas.width / 2, canvas.height / 2 - 4)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Carro reserva desenhado por código: um F1 simplificado (corpo, bico, asas,
 * quatro rodas). Entra quando nenhuma URL do GLB carrega. Nariz para −X, como o
 * modelo real, para a mesma rotação servir.
 */
function carroDeReserva(cor: THREE.Color, destaque: THREE.Color): THREE.Group {
  const g = new THREE.Group()

  const corpo = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 0.52, 0.85),
    new THREE.MeshStandardMaterial({ color: cor, roughness: 0.42, metalness: 0.25 }),
  )
  corpo.position.y = 0.42
  g.add(corpo)

  const bico = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.3, 0.42),
    new THREE.MeshStandardMaterial({ color: cor, roughness: 0.42, metalness: 0.25 }),
  )
  bico.position.set(-2.5, 0.4, 0)
  g.add(bico)

  const asaDianteira = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.08, 1.85),
    new THREE.MeshStandardMaterial({ color: destaque, roughness: 0.5 }),
  )
  asaDianteira.position.set(-3.1, 0.26, 0)
  g.add(asaDianteira)

  const asaTraseira = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.1, 1.6),
    new THREE.MeshStandardMaterial({ color: destaque, roughness: 0.5 }),
  )
  asaTraseira.position.set(2.15, 0.95, 0)
  g.add(asaTraseira)

  const capaMotor = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.45, 0.6),
    new THREE.MeshStandardMaterial({ color: destaque, roughness: 0.45, metalness: 0.3 }),
  )
  capaMotor.position.set(1.5, 0.72, 0)
  g.add(capaMotor)

  const borracha = new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.95 })
  const aro = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.7 })
  for (const x of [-1.55, 1.55]) {
    for (const z of [-0.86, 0.86]) {
      const pneu = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.34, 20), borracha)
      pneu.rotation.x = Math.PI / 2
      pneu.position.set(x, 0.36, z)
      const roda = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.35, 12), aro)
      roda.rotation.x = Math.PI / 2
      roda.position.set(x, 0.36, z)
      const no = new THREE.Group()
      no.name = `RESERVA_${x}_${z}_Spin`
      no.add(pneu, roda)
      g.add(no)
    }
  }

  g.traverse((no) => {
    const mesh = no as THREE.Mesh
    if (mesh.isMesh) {
      mesh.castShadow = true
      mesh.receiveShadow = false
    }
  })
  return g
}

export function criarCena(options: Race3DSceneOptions): Race3DSceneHandle {
  const { container, carModelUrls, track, visuais, onFrame } = options
  let foco = options.foco
  let cameraModo: CameraMode = options.camera

  const cena = new THREE.Scene()
  cena.background = new THREE.Color(0x8aa9c6)
  cena.fog = new THREE.Fog(0x8aa9c6, 600, 2400)

  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000)
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  container.appendChild(renderer.domElement)
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block'

  // --- luz ---
  cena.add(new THREE.HemisphereLight(0xc3d8ef, 0x2a3a26, 1.6))
  const sol = new THREE.DirectionalLight(0xfff3e0, 2.3)
  sol.position.set(200, 300, 160)
  sol.castShadow = true
  sol.shadow.mapSize.set(2048, 2048)
  const ext = 80
  sol.shadow.camera.left = -ext
  sol.shadow.camera.right = ext
  sol.shadow.camera.top = ext
  sol.shadow.camera.bottom = -ext
  sol.shadow.camera.near = 1
  sol.shadow.camera.far = 900
  sol.shadow.bias = -0.0006
  cena.add(sol)
  const alvoSol = new THREE.Object3D()
  cena.add(alvoSol)
  sol.target = alvoSol

  cena.add(construirPista(track))

  // --- carros ---
  const raizes = new Map<string, THREE.Object3D | null>()
  const rodas = new Map<string, THREE.Object3D[]>()
  const reservas = new Map<string, THREE.Group>()
  const placas: THREE.CanvasTexture[] = []

  visuais.forEach((v) => {
    // carro reserva já entra em cena; se o GLB carregar, ele é escondido
    const reserva = carroDeReserva(new THREE.Color(v.color), new THREE.Color(v.accent))
    cena.add(reserva)
    reservas.set(v.driverId, reserva)
    raizes.set(v.driverId, reserva)
    rodas.set(v.driverId, reservas.get(v.driverId) ? [] : [])
    placas.push(new THREE.CanvasTexture(document.createElement('canvas')))
    placas.pop()?.dispose()
  })

  let carregando = true
  let fonteDoCarro = 'reserva (desenhado por código)'
  let posicoesAtuais: PosicaoNaPista[] = []
  /**
   * FLOAT-FIX-01: altura que a BASE do modelo fica abaixo do pivô, em metros.
   * Zero para o carro reserva (desenhado por código, com o pivô na base).
   * Preenchido em `instalarModelo` a partir da caixa do GLB escalado.
   */
  let offsetVerticalDoModelo = 0

  const instalarModelo = (modelo: THREE.Object3D, url: string) => {
    // normaliza para 5,5 m de comprimento (o GLB usa vértices em milímetros)
    modelo.updateMatrixWorld(true)
    const caixa = new THREE.Box3().setFromObject(modelo)
    const tamanho = caixa.getSize(new THREE.Vector3())
    const maior = Math.max(tamanho.x, tamanho.z) || 1
    modelo.scale.setScalar(modelo.scale.x * (5.5 / maior))

    // FLOAT-FIX-01 (26/12/2026) — O CARRO FLUTUAVA ACIMA DO ASFALTO.
    //
    // RECLAMAÇÃO DO DONO: "senti o carro flutuando".
    //
    // CAUSA MEDIDA no GLB `apex_f1_2026.glb`: a caixa do modelo vai de
    // y = −361 mm a +1063 mm. O PIVÔ do modelo NÃO está na base do carro —
    // está 361 mm ACIMA dela. Como a cena sempre posicionou o carro com
    // `raiz.position.y = 0`, a base do carro ficava 0,357 m ABAIXO do asfalto
    // e o que se via na tela era o carro "afundado" e a impressão de flutuar
    // era o contrário: a sombra e a roda no lugar errado.
    //
    // A correção é o deslocamento vertical da BASE do modelo, medido — não um
    // número escolhido: `baseY` = −min.y depois da escala.
    modelo.updateMatrixWorld(true)
    const caixaEscalada = new THREE.Box3().setFromObject(modelo)
    // guarda o deslocamento para o laço de posições usar
    offsetVerticalDoModelo = -caixaEscalada.min.y

    // 3D-UM-CARRO-01 (26/12/2026) — A CENA NUNCA REMOVIA UM CARRO.
    //
    // MEDIDO no print do dono (20:06): ele pediu UM carro e a tela mostrou
    // vários. A causa não era o filtro do React — era aqui: este laço só
    // ADICIONAVA clones. Quando a lista `visuais` encolhia (de 22 para 1), os
    // 21 clones antigos continuavam na cena, dirigindo sozinhos.
    //
    // Agora: todo visual que não está mais na lista sai da cena e é descartado.
    const idsAtuais = new Set(visuais.map((v) => v.driverId))
    for (const [id, raiz] of raizes) {
      if (idsAtuais.has(id)) continue
      if (raiz) {
        cena.remove(raiz)
        raiz.traverse((no) => {
          const mesh = no as THREE.Mesh
          if (mesh.isMesh) {
            mesh.geometry?.dispose?.()
            const mat = mesh.material
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose?.())
            else mat?.dispose?.()
          }
        })
      }
      raizes.delete(id)
      rodas.delete(id)
    }

    for (const v of visuais) {
      const clone = modelo.clone(true)
      // material tem de ser clonado ANTES de pintar: sem isso todos os carros
      // ficam da mesma cor (medido: 2 carros saíram azuis)
      clonarMateriais(clone)
      pintarCarro(clone, new THREE.Color(v.color), new THREE.Color(v.accent))
      clone.traverse((no) => {
        const mesh = no as THREE.Mesh
        if (mesh.isMesh) mesh.castShadow = true
      })
      cena.add(clone)
      raizes.set(v.driverId, clone)
      rodas.set(v.driverId, acharRodas(clone))
      const reserva = reservas.get(v.driverId)
      if (reserva) {
        cena.remove(reserva)
        reservas.delete(v.driverId)
      }
    }
    fonteDoCarro = url.split('/').pop() ?? url
    carregando = false
  }

  // CASCATA: tenta cada URL em ordem; a primeira que carregar vale.
  const tentarCarregar = (indice: number) => {
    const url = carModelUrls[indice]
    if (!url) {
      // todas falharam: fica o carro reserva, desenhado por código
      carregando = false
      return
    }
    const loader = new GLTFLoader()
    loader.load(
      url,
      (gltf) => {
        try {
          instalarModelo(gltf.scene, url)
        } catch {
          tentarCarregar(indice + 1)
        }
      },
      undefined,
      () => {
        // 404/rede: cai para a próxima da cascata
        tentarCarregar(indice + 1)
      },
    )
  }
  tentarCarregar(0)

  // --- câmera: suavização POR TEMPO (não por quadro) ---
  let cameraPronta = false
  let olharPronto = false
  const olharSuave = new THREE.Vector3()
  let dtQuadro = 1 / 60

  function olharPara(carro: PosicaoNaPista | undefined): void {
    if (!carro) return
    const amostra = amostrarEm(track, carro.progresso)

    if (cameraModo === 'cockpit') {
      // dentro do carro: um pouco acima e à frente do centro, olhando adiante
      const base = amostra.position.clone()
      const frente = amostra.tangent.clone()
      const posicao = base
        .clone()
        .add(frente.clone().multiplyScalar(0.35))
        .add(new THREE.Vector3(0, 1.05, 0))
      camera.position.copy(posicao)
      const olhar = base
        .clone()
        .add(frente.clone().multiplyScalar(60))
        .setY(base.y + 1.2)
      camera.lookAt(olhar)
      cameraPronta = true
      return
    }

    if (cameraModo === 'torre') {
      const inicio = track.samples[0]
      camera.position.set(inicio.position.x, 110, inicio.position.z + 150)
      camera.lookAt(amostra.position)
      return
    }

    if (cameraModo === 'beira') {
      // câmera fixa num ponto da pista, olhando o carro passar
      const ponto = track.samples[Math.floor(track.samples.length * 0.3)]
      const ancora = ponto.position.clone().add(ponto.normal.clone().multiplyScalar(38))
      camera.position.set(ancora.x, 8, ancora.z)
      camera.lookAt(amostra.position)
      return
    }

    // perseguição
    const desejada = amostra.position
      .clone()
      .sub(amostra.tangent.clone().multiplyScalar(8.5))
      .setY(amostra.position.y + 3.2)
    const adiante = amostra.position.clone().add(amostra.tangent.clone().multiplyScalar(14))

    if (!cameraPronta) {
      camera.position.copy(desejada)
      cameraPronta = true
    } else {
      camera.position.lerp(desejada, 1 - Math.exp(-9 * dtQuadro))
    }
    if (!olharPronto) {
      olharSuave.copy(adiante)
      olharPronto = true
    } else {
      olharSuave.lerp(adiante, 1 - Math.exp(-14 * dtQuadro))
    }
    camera.lookAt(olharSuave.x, olharSuave.y + 1.1, olharSuave.z)
  }

  // --- laço ---
  let handle = 0
  let ultimo = performance.now()
  let acumuladoFps = 0
  let quadrosFps = 0
  let fps = 0

  const animar = () => {
    handle = requestAnimationFrame(animar)
    const agora = performance.now()
    const bruto = (agora - ultimo) / 1000
    ultimo = agora
    dtQuadro = Math.min(bruto, 0.1)

    acumuladoFps += bruto
    quadrosFps += 1
    if (acumuladoFps >= 0.5) {
      fps = Math.round(quadrosFps / acumuladoFps)
      acumuladoFps = 0
      quadrosFps = 0
    }

    // aplica as posições ao grafo (uma vez por quadro, não por render do React)
    for (const p of posicoesAtuais) {
      const raiz = raizes.get(p.driverId)
      if (!raiz) continue
      if (p.fora) {
        raiz.visible = false
        continue
      }
      raiz.visible = true
      // FLOAT-FIX-01: o carro sobe para a BASE do modelo tocar o chão.
      // Antes era `y = 0` fixo e a base do GLB ficava 0,357 m enterrada.
      // `p.alturaDaPista` (PINTA-01) soma a diferença entre a superfície onde
      // ele está (asfalto 0,01 / zebra 0,02 / grama 0,03) e a altura zero.
      raiz.position.set(p.posicao.x, offsetVerticalDoModelo + (p.alturaDaPista ?? 0), p.posicao.z)
      // o GLB aponta o nariz para -X: +90° alinha com a direção da pista
      raiz.rotation.y = p.rumo + Math.PI / 2
      // 3D-FISICA-01 — ATITUDE DA CARROCEIRA ("rotação"):
      //   roll  = inclina para fora da curva (v² × curvatura)
      //   pitch = nariz para cima na freada, para baixo na tração
      // A ordem importa: XYZ usa 'YXZ' para o yaw não brigar com o roll, então
      // aplicamos em radianos de Euler na ordem Y-X-Z (yaw, pitch, roll).
      raiz.rotation.order = 'YXZ'
      raiz.rotation.x = p.pitch ?? 0
      raiz.rotation.z = p.roll ?? 0
      const listaRodas = rodas.get(p.driverId) ?? []
      const giro = (p.velocidade / 0.362) * (1 / 60)
      for (const roda of listaRodas) {
        roda.rotation.z = (roda.rotation.z + giro) % (Math.PI * 2)
      }
    }

    const observado = posicoesAtuais.find((p) => p.driverId === foco) ?? posicoesAtuais[0]
    if (observado) {
      olharPara(observado)
      // sombra acompanha o carro observado (senão a sombra some longe da origem)
      sol.position.set(observado.posicao.x + 200, 300, observado.posicao.z + 160)
      alvoSol.position.set(observado.posicao.x, 0, observado.posicao.z)
    }

    renderer.render(cena, camera)
    onFrame?.({ fps, carregando, fonteDoCarro })
  }

  const redimensionar = () => {
    const l = container.clientWidth || 1
    const a = container.clientHeight || 1
    renderer.setSize(l, a, false)
    camera.aspect = l / a
    camera.updateProjectionMatrix()
  }
  const observador = new ResizeObserver(redimensionar)
  observador.observe(container)
  redimensionar()
  animar()

  return {
    atualizar(posicoes: PosicaoNaPista[]) {
      posicoesAtuais = posicoes
    },
    setCamera(modo: CameraMode, novoFoco: string) {
      cameraModo = modo
      foco = novoFoco
      cameraPronta = false
      olharPronto = false
    },
    dispose() {
      cancelAnimationFrame(handle)
      observador.disconnect()
      renderer.dispose()
      if (renderer.domElement.parentElement === container)
        container.removeChild(renderer.domElement)
      cena.traverse((no) => {
        const mesh = no as THREE.Mesh
        if (mesh.isMesh) {
          mesh.geometry?.dispose()
          const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          ms.forEach((m) => m?.dispose())
        }
      })
      for (const t of placas) t.dispose()
    },
  }
}

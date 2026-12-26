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
 * Câmeras:
 *  - cockpit: dentro do carro do piloto escolhido (a visão que o dono pediu)
 *  - perseguição: atrás e acima do carro escolhido
 *  - torre: alta, olhando o líder
 *  - beira da pista: fixa num ponto, o carro passando
 *
 * Cores: usa a cor REAL da equipe quando ela vem no dado (`teamColor`) e mantém
 * as pinturas por nome de material do GLB (PINTURA_PRINCIPAL etc.).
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
  carModelUrl: string
  track: Track
  /** Um visual por piloto. */
  visuais: CarVisual[]
  /** Piloto observado no cockpit/perseguição. */
  foco: string
  camera: CameraMode
  onFrame?: (info: { fps: number; carregando: boolean }) => void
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

export function criarCena(options: Race3DSceneOptions): Race3DSceneHandle {
  const { container, carModelUrl, track, visuais, onFrame } = options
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
  const placeholders = new Map<string, THREE.Mesh>()
  visuais.forEach((v) => {
    const ph = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.9, 5),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(v.color), roughness: 0.5 }),
    )
    ph.position.y = 0.5
    ph.castShadow = true
    cena.add(ph)
    placeholders.set(v.driverId, ph)
    raizes.set(v.driverId, null)
    rodas.set(v.driverId, [])
  })

  let carregando = true
  let posicoesAtuais: PosicaoNaPista[] = []

  const loader = new GLTFLoader()
  loader.load(
    carModelUrl,
    (gltf) => {
      const modelo = gltf.scene
      // normaliza para 5,5 m de comprimento (o GLB usa vértices em milímetros)
      const caixa = new THREE.Box3().setFromObject(modelo)
      const tamanho = caixa.getSize(new THREE.Vector3())
      modelo.scale.setScalar(modelo.scale.x * (5.5 / Math.max(tamanho.x, tamanho.z)))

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
        const ph = placeholders.get(v.driverId)
        if (ph) ph.visible = false
      }
      carregando = false
    },
    undefined,
    () => {
      // sem o GLB a corrida continua com os blocos: não travar por falta de arte
      carregando = false
    },
  )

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
      const raiz = raizes.get(p.driverId) ?? placeholders.get(p.driverId)
      if (!raiz) continue
      if (p.fora) {
        raiz.visible = false
        continue
      }
      raiz.visible = true
      raiz.position.set(p.posicao.x, 0, p.posicao.z)
      // o GLB aponta o nariz para -X: +90° alinha com a direção da pista
      raiz.rotation.y = p.rumo + Math.PI / 2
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
    onFrame?.({ fps, carregando })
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
    },
  }
}

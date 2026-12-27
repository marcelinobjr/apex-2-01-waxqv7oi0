import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  GARAGEM_3D_CAMERA_PRESETS,
  GARAGEM_3D_DEFAULT_CAMERA_ID,
  GARAGEM_3D_MATERIAL_NAMES,
  getGaragem3dModelUrls,
  type Garagem3dTeamStyle,
  type Garagem3dTyreCompound,
} from '@/config/garagem3dAssets'
import {
  aplicarTexturaDeLivery,
  assarLivery,
  coresDaEquipe,
  derivarDestaque,
} from '@/services/garagem3dLivery'

/**
 * Garagem 3D do APEX 2.01 — o carro no box, com a pintura real da equipe.
 *
 * Diferente da garagem do 2.0, aqui NÃO existem os interruptores de bancada
 * (modelo candidato, textura de teste, rodas girando): o dono já disse que não
 * quer enfeite. Fica o que ele pediu — ver os carros 3D com a pintura de cada
 * equipe, escolher a equipe, o composto de pneu e a câmera (incluindo cockpit).
 *
 * É SÓ LEITURA: as cores vêm do catálogo da carreira; nada é gravado.
 */

export type Garagem3dCameraId = string

export interface Garagem3dSceneOptions {
  container: HTMLElement
  /** Cores da equipe (pintura). */
  teamStyle: Garagem3dTeamStyle
  /** Composto de pneu escolhido (colore a faixa do pneu). */
  compound: Garagem3dTyreCompound
  /** Modelo inicial (id do preset de câmera). */
  cameraId: string
  onProgress?: (fracao: number) => void
  onReady?: () => void
  onError?: (motivo: string) => void
  /** Dimensões do modelo carregado, para a página exibir. */
  onModelInfo?: (info: { url: string; triangles: number }) => void
}

export interface Garagem3dSceneHandle {
  setTeamStyle: (style: Garagem3dTeamStyle) => void
  setCompound: (compound: Garagem3dTyreCompound) => void
  setCamera: (cameraId: string) => void
  dispose: () => void
}

function disposeDeep(raiz: THREE.Object3D): void {
  raiz.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    mesh.geometry?.dispose()
    const mat = mesh.material
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
    else mat?.dispose()
  })
}

/** Placa com o nome da equipe, desenhada em canvas (sem textura externa). */
function texturaPlaca(style: Garagem3dTeamStyle): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = style.principal
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = style.destaque
    ctx.fillRect(0, canvas.height - 26, canvas.width, 26)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 92px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(style.teamName.toUpperCase(), canvas.width / 2, canvas.height / 2 - 8)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function criarGaragem(options: Garagem3dSceneOptions): Garagem3dSceneHandle {
  const { container } = options

  const cena = new THREE.Scene()
  cena.background = new THREE.Color(0x14161b)

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200)
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  container.appendChild(renderer.domElement)
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block'

  // Iluminação de estúdio (ambiente + direcional com sombra)
  const pmrem = new THREE.PMREMGenerator(renderer)
  cena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  cena.environmentIntensity = 0.9

  const sol = new THREE.DirectionalLight(0xfff2e0, 2.6)
  sol.position.set(4, 8, 5)
  sol.castShadow = true
  sol.shadow.mapSize.set(2048, 2048)
  sol.shadow.camera.left = -8
  sol.shadow.camera.right = 8
  sol.shadow.camera.top = 8
  sol.shadow.camera.bottom = -8
  sol.shadow.camera.near = 0.5
  sol.shadow.camera.far = 24
  sol.shadow.bias = -0.0004
  cena.add(sol)
  cena.add(new THREE.HemisphereLight(0xdde7ff, 0x2c2f36, 0.4))

  // --- Box de pit: piso, faixas e parede com o nome da equipe ---
  const box = new THREE.Group()
  cena.add(box)

  const piso = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 18),
    new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.94 }),
  )
  piso.rotation.x = -Math.PI / 2
  piso.receiveShadow = true
  box.add(piso)

  const matFaixa = new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.8 })
  const faixa = (largura: number, prof: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(largura, prof), matFaixa)
    m.rotation.x = -Math.PI / 2
    m.position.set(x, 0.01, z)
    box.add(m)
  }
  faixa(0.14, 16, -6.2, -1)
  faixa(0.14, 16, 6.2, -1)

  const parede = new THREE.Mesh(
    new THREE.BoxGeometry(22, 5, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.9 }),
  )
  parede.position.set(0, 2.5, -7.2)
  box.add(parede)

  let texturaEquipe = texturaPlaca(options.teamStyle)
  const painel = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 2.25),
    new THREE.MeshStandardMaterial({ map: texturaEquipe, roughness: 0.65 }),
  )
  painel.position.set(0, 3.1, -7.03)
  box.add(painel)

  // --- Controles de órbita ---
  const controles = new OrbitControls(camera, renderer.domElement)
  controles.enableDamping = true
  controles.dampingFactor = 0.08
  controles.minDistance = 2.5
  controles.maxDistance = 16
  controles.maxPolarAngle = 1.53
  controles.target.set(0, 0.45, 0)

  const aplicarCamera = (id: string) => {
    const preset =
      GARAGEM_3D_CAMERA_PRESETS.find((p) => p.id === id) ??
      GARAGEM_3D_CAMERA_PRESETS.find((p) => p.id === GARAGEM_3D_DEFAULT_CAMERA_ID) ??
      GARAGEM_3D_CAMERA_PRESETS[0]
    camera.position.set(...preset.position)
    controles.target.set(...preset.target)
    controles.update()
  }
  aplicarCamera(options.cameraId)

  // --- Carro ---
  let carro: THREE.Group | null = null
  const pintura: THREE.MeshStandardMaterial[] = []
  const secundaria: THREE.MeshStandardMaterial[] = []
  const destaque: THREE.MeshStandardMaterial[] = []
  const faixaPneu: THREE.MeshStandardMaterial[] = []
  let descartado = false

  // LIVERY-01: a textura de livery viva. Precisamos descartá-la ao trocar de
  // equipe, senão cada troca vaza uma textura de 2048×2048 na GPU.
  let texturaLivery: THREE.CanvasTexture | null = null

  const aplicarPintura = () => {
    // LIVERY-01 — A PINTURA DEIXA DE SER COR SÓLIDA.
    //
    // Antes: `m.color.set(principal)` nos três materiais e pronto — três blocos
    // chapados, sem faixa, sem filete. Era o que a garagem mostrava.
    //
    // Agora os materiais de pintura recebem a TEXTURA desenhada no molde UV do
    // carro (`garagem3dLivery`), com base, faixa diagonal, filetes de contraste
    // e bloco traseiro. Só os materiais de pintura recebem mapa: PNEU, ARO,
    // CARBONO e companhia não têm `TEXCOORD_0` no modelo e o mapa seria ignorado.
    const cores = coresDaEquipe(
      options.teamStyle.teamName,
      options.teamStyle.principal,
      options.teamStyle.secundaria,
      options.teamStyle.destaque,
    )
    // equipe fora da tabela: deriva os filetes da primária, como antes
    if (!cores.destaque) cores.destaque = derivarDestaque(cores.principal)

    texturaLivery?.dispose()
    const materiais = [...pintura, ...secundaria, ...destaque]

    // ASSA a livery NO PRÓPRIO MODELO — não depende de arquivo nenhum, então
    // não existe 404 e não existe `<equipe>.png` faltando. Se o modelo não
    // tiver UV (o carro leve sem textura), cai na cor sólida, como era antes.
    const assada = carro ? assarLivery(carro, cores) : null
    if (assada) {
      texturaLivery = assada
      aplicarTexturaDeLivery(materiais, assada)
    } else {
      // sem UV: pinta por cor, o comportamento anterior
      for (const m of pintura) m.color.set(options.teamStyle.principal)
      for (const m of secundaria) m.color.set(options.teamStyle.secundaria)
      for (const m of destaque) m.color.set(options.teamStyle.destaque)
    }

    for (const m of faixaPneu) m.color.set(options.compound.cor)
    // a placa do fundo acompanha a equipe
    texturaEquipe.dispose()
    texturaEquipe = texturaPlaca(options.teamStyle)
    const matPainel = painel.material as THREE.MeshStandardMaterial
    matPainel.map = texturaEquipe
    matPainel.needsUpdate = true
  }

  // cascata de URLs: raw primeiro (o jsDelivr recusa este repositório)
  const urls = getGaragem3dModelUrls(window.innerWidth < 768)
  const loader = new GLTFLoader()

  const tentar = (indice: number) => {
    if (descartado) return
    const url = urls[indice]
    if (!url) {
      options.onError?.('Não foi possível carregar o modelo do carro em nenhuma fonte.')
      return
    }
    loader.load(
      url,
      (gltf) => {
        if (descartado) return
        const modelo = gltf.scene
        modelo.updateMatrixWorld(true)
        const caixa = new THREE.Box3().setFromObject(modelo)
        // aterra o carro no chão do box
        modelo.position.y = -caixa.min.y

        // CLASSIFICA OS MATERIAIS POR NOME ANTES DE PINTAR.
        // Atenção: clone() compartilha material — por isso cada material é
        // clonado aqui, para o carro da garagem e o da corrida não se pintarem
        // um ao outro (medido: sem isso, dois carros saem da mesma cor).
        modelo.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (!mesh.isMesh) return
          mesh.castShadow = true
          mesh.receiveShadow = false
          const original = mesh.material
          const lista = Array.isArray(original) ? original : original ? [original] : []
          const copias = lista.map((m) => {
            const std = (m as THREE.MeshStandardMaterial).clone()
            const nome = (std.name || '').toUpperCase()
            if (nome.includes(GARAGEM_3D_MATERIAL_NAMES.principal)) pintura.push(std)
            else if (nome.includes(GARAGEM_3D_MATERIAL_NAMES.secundaria)) secundaria.push(std)
            else if (nome.includes(GARAGEM_3D_MATERIAL_NAMES.destaque)) destaque.push(std)
            else if (nome.includes(GARAGEM_3D_MATERIAL_NAMES.pneuFaixa)) faixaPneu.push(std)
            return std
          })
          if (copias.length) mesh.material = Array.isArray(original) ? copias : copias[0]
        })

        carro = modelo as unknown as THREE.Group
        cena.add(carro)
        aplicarPintura()

        let triangulos = 0
        modelo.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (!mesh.isMesh || !mesh.geometry) return
          const g = mesh.geometry
          const pos = g.getAttribute('position')
          triangulos += Math.floor((g.index ? g.index.count : pos ? pos.count : 0) / 3)
        })
        options.onModelInfo?.({ url: url.split('/').pop() ?? url, triangles: triangulos })
        options.onProgress?.(1)
        options.onReady?.()
      },
      (evento) => {
        if (evento.total > 0) options.onProgress?.(evento.loaded / evento.total)
      },
      () => {
        // próxima fonte da cascata
        tentar(indice + 1)
      },
    )
  }
  tentar(0)

  // --- laço ---
  let handle = 0
  const animar = () => {
    handle = requestAnimationFrame(animar)
    controles.update()
    renderer.render(cena, camera)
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
    setTeamStyle(style) {
      options.teamStyle = style
      aplicarPintura()
    },
    setCompound(compound) {
      options.compound = compound
      for (const m of faixaPneu) m.color.set(compound.cor)
    },
    setCamera(id) {
      aplicarCamera(id)
    },
    dispose() {
      descartado = true
      cancelAnimationFrame(handle)
      observador.disconnect()
      controles.dispose()
      pmrem.dispose()
      texturaEquipe.dispose()
      texturaLivery?.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container)
        container.removeChild(renderer.domElement)
      if (carro) disposeDeep(carro)
      cena.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (mesh.isMesh) disposeDeep(mesh)
      })
    },
  }
}

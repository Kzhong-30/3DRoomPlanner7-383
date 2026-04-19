import { Canvas, useThree, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF, Environment, PerspectiveCamera } from '@react-three/drei'
import { Suspense, useEffect, useRef, useMemo, useState, useCallback } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three-stdlib'

function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    window.innerWidth <= 768
  )
}

const TOUCH = {
  ROTATE: 0,
  DOLLY_PAN: 1,
}

function ModelWithLOD({ url }: { url: string }) {
  const { scene } = useGLTF(url)
  const groupRef = useRef<THREE.Group>(null)
  const isMobile = useMemo(() => isMobileDevice(), [])

  useEffect(() => {
    if (!groupRef.current || !scene) return

    while (groupRef.current.children.length > 0) {
      const child = groupRef.current.children[0]
      groupRef.current.remove(child)
    }

    const clonedScene = scene.clone(true)

    clonedScene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true
        child.receiveShadow = true

        if (isMobile && child.geometry) {
          const geometry = child.geometry
          const positionAttr = geometry.attributes.position

          if (positionAttr && positionAttr.count > 5000) {
            const targetCount = Math.floor(positionAttr.count * 0.6)
            const indices: number[] = []

            for (let i = 0; i < positionAttr.count; i++) {
              if (indices.length < targetCount) {
                indices.push(i)
              }
            }

            const newGeometry = new THREE.BufferGeometry()
            const positions: number[] = []
            const normals: number[] = []
            const uvs: number[] = []

            for (const idx of indices) {
              positions.push(positionAttr.getX(idx), positionAttr.getY(idx), positionAttr.getZ(idx))

              if (geometry.attributes.normal) {
                normals.push(
                  geometry.attributes.normal.getX(idx),
                  geometry.attributes.normal.getY(idx),
                  geometry.attributes.normal.getZ(idx),
                )
              }

              if (geometry.attributes.uv) {
                uvs.push(geometry.attributes.uv.getX(idx), geometry.attributes.uv.getY(idx))
              }
            }

            newGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
            if (normals.length > 0) {
              newGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
            }
            if (uvs.length > 0) {
              newGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
            }

            child.geometry = newGeometry
          }
        }
      }
    })

    groupRef.current.add(clonedScene)
  }, [scene, isMobile])

  return <group ref={groupRef} />
}

function CameraController({ modelUrl }: { modelUrl: string }) {
  const { scene, camera } = useThree()
  const controlsRef = useRef<any>(null)
  const targetPosition = useRef(new THREE.Vector3())
  const targetLookAt = useRef(new THREE.Vector3())
  const isAnimating = useRef(false)
  const animationProgress = useRef(0)
  const startPosition = useRef(new THREE.Vector3())
  const startLookAt = useRef(new THREE.Vector3())

  const focusOnModel = useCallback(
    (object: THREE.Object3D) => {
      const box = new THREE.Box3().setFromObject(object)
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())

      const maxDim = Math.max(size.x, size.y, size.z)
      const fov = (camera as THREE.PerspectiveCamera).fov * (Math.PI / 180)
      let cameraZ = Math.abs(maxDim / 2 / Math.tan(fov / 2))
      cameraZ *= 2.5

      startPosition.current.copy(camera.position)
      startLookAt.current.set(0, 0, 0)

      targetPosition.current.set(center.x, center.y, center.z + cameraZ)
      targetLookAt.current.copy(center)

      isAnimating.current = true
      animationProgress.current = 0
    },
    [camera],
  )

  useEffect(() => {
    const loader = new GLTFLoader()

    loader.load(
      modelUrl,
      (gltf) => {
        const model = gltf.scene
        scene.add(model)
        focusOnModel(model)
      },
      undefined,
      (error) => {
        console.error('Error loading model:', error)
      },
    )
  }, [modelUrl, scene, focusOnModel])

  useFrame((_, delta) => {
    if (controlsRef.current) {
      controlsRef.current.update()
    }

    if (isAnimating.current && controlsRef.current) {
      animationProgress.current += delta * 1.5

      if (animationProgress.current >= 1) {
        animationProgress.current = 1
        isAnimating.current = false
      }

      const t = animationProgress.current
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

      camera.position.lerpVectors(startPosition.current, targetPosition.current, ease)
      controlsRef.current.target.lerpVectors(startLookAt.current, targetLookAt.current, ease)
    }
  })

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.8}
      panSpeed={0.8}
      zoomSpeed={0.8}
      minDistance={1}
      maxDistance={100}
      enablePan
      touches={{
        ONE: TOUCH.ROTATE,
        TWO: TOUCH.DOLLY_PAN,
      }}
    />
  )
}

function Scene() {
  const modelUrl = '/farm.gltf'

  return (
    <>
      <PerspectiveCamera makeDefault position={[5, 5, 5]} fov={50} />
      <CameraController modelUrl={modelUrl} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[10, 10, 5]} intensity={1} castShadow />
      <directionalLight position={[-10, -10, -5]} intensity={0.5} />
      <Suspense fallback={null}>
        <Environment preset="city" />
        <ModelWithLOD url={modelUrl} />
      </Suspense>
      <gridHelper args={[20, 20, '#444444', '#222222']} />
    </>
  )
}

export default function RoomPlanner() {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const preventDefaults = (e: TouchEvent) => {
      e.preventDefault()
    }

    container.addEventListener('touchstart', preventDefaults, { passive: false })
    container.addEventListener('touchmove', preventDefaults, { passive: false })
    container.addEventListener('touchend', preventDefaults, { passive: false })
    container.addEventListener('touchcancel', preventDefaults, { passive: false })

    return () => {
      container.removeEventListener('touchstart', preventDefaults)
      container.removeEventListener('touchmove', preventDefaults)
      container.removeEventListener('touchend', preventDefaults)
      container.removeEventListener('touchcancel', preventDefaults)
    }
  }, [])

  const isMobile = useMemo(() => isMobileDevice(), [])

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        touchAction: 'none',
        overscrollBehavior: 'none',
        position: 'relative',
      }}>
      <Canvas
        gl={{
          antialias: !isMobile,
          powerPreference: isMobile ? 'low-power' : 'high-performance',
          stencil: false,
          depth: true,
          alpha: false,
        }}
        dpr={isMobile ? [1, 1.5] : [1, 2]}
        camera={{ position: [5, 5, 5], fov: 50 }}
        style={{ touchAction: 'none' }}>
        <Scene />
      </Canvas>
    </div>
  )
}

import { Canvas, useThree, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF, Environment, Html } from '@react-three/drei'
import { Suspense, useRef, useEffect, useMemo, useState, useCallback } from 'react'
import * as THREE from 'three'

function Model({ url, position }: { url: string; position: [number, number, number] }) {
  const { scene } = useGLTF(url)
  const { camera } = useThree()
  const groupRef = useRef<THREE.Group>(null!)

  const clonedScene = useMemo(() => {
    const cloned = scene.clone(true)
    cloned.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true
        child.receiveShadow = true
      }
    })
    return cloned
  }, [scene])

  useFrame(() => {
    if (!groupRef.current) return
    const distance = camera.position.distanceTo(groupRef.current.position)

    groupRef.current.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        const mat = child.material as THREE.MeshStandardMaterial
        if (distance > 12) {
          if (mat.map) mat.map.anisotropy = 1
          if (mat.normalMap) mat.normalMap = null
        }
      }
    })
  })

  return (
    <group ref={groupRef} position={position}>
      <primitive object={clonedScene} />
    </group>
  )
}

function RoomContent({ onLoaded }: { onLoaded: (box: THREE.Box3) => void }) {
  const groupRef = useRef<THREE.Group>(null!)

  const handleLoaded = useCallback(() => {
    if (!groupRef.current) return
    setTimeout(() => {
      const box = new THREE.Box3().setFromObject(groupRef.current!)
      onLoaded(box)
    }, 100)
  }, [onLoaded])

  useEffect(() => {
    handleLoaded()
  }, [handleLoaded])

  return (
    <group ref={groupRef}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial color="#cccccc" roughness={0.8} />
      </mesh>

      <mesh position={[-10, 2.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.2, 5, 20]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[10, 2.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.2, 5, 20]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, 2.5, -10]} castShadow receiveShadow>
        <boxGeometry args={[20, 5, 0.2]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, 5, 0]} castShadow receiveShadow>
        <boxGeometry args={[20, 0.2, 20]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>

      <Suspense fallback={null}>
        <Model url="/farm.gltf" position={[-3, 0, -3]} />
        <Model url="/bottle.gltf" position={[3, 0, -3]} />
        <Model url="/ramen.gltf" position={[0, 0, 3]} />
      </Suspense>
    </group>
  )
}

function CameraController({ targetBox }: { targetBox: THREE.Box3 | null }) {
  const { camera } = useThree()
  const controlsRef = useRef<any>(null!)

  useEffect(() => {
    if (!targetBox || !controlsRef.current) return

    const center = new THREE.Vector3()
    targetBox.getCenter(center)

    const size = new THREE.Vector3()
    targetBox.getSize(size)
    const maxDim = Math.max(size.x, size.y, size.z)
    const fov = camera.fov * (Math.PI / 180)
    const cameraZ = Math.abs(maxDim / 2 / Math.tan(fov / 2)) * 1.5

    const startPos = new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z)
    const endPos = new THREE.Vector3(center.x, center.y + maxDim * 0.5, center.z + cameraZ)
    const startTarget = new THREE.Vector3(
      controlsRef.current.target.x,
      controlsRef.current.target.y,
      controlsRef.current.target.z,
    )

    let progress = 0
    const animate = () => {
      progress += 0.02
      if (progress <= 1) {
        const t = progress * progress * (3 - 2 * progress)
        camera.position.lerpVectors(startPos, endPos, t)
        controlsRef.current.target.lerpVectors(startTarget, center, t)
        controlsRef.current.update()
        requestAnimationFrame(animate)
      }
    }
    animate()
  }, [targetBox, camera])

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={true}
      dampingFactor={0.05}
      enablePan={true}
      enableZoom={true}
      enableRotate={true}
      minDistance={1}
      maxDistance={30}
      minPolarAngle={0.1}
      maxPolarAngle={Math.PI / 2 - 0.1}
      rotateSpeed={0.8}
      zoomSpeed={0.8}
      panSpeed={0.8}
    />
  )
}

function LoadingScreen() {
  return (
    <Html center>
      <div
        style={{
          background: 'rgba(0,0,0,0.8)',
          padding: '20px 40px',
          borderRadius: '10px',
          color: 'white',
          fontFamily: 'Inter, sans-serif',
          fontSize: '16px',
        }}>
        Loading 3D Room Planner...
      </div>
    </Html>
  )
}

function Scene() {
  const [boundingBox, setBoundingBox] = useState<THREE.Box3 | null>(null)

  return (
    <>
      <ambientLight intensity={0.5 * Math.PI} />
      <directionalLight
        position={[10, 15, 10]}
        intensity={1.5}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-far={50}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={15}
        shadow-camera-bottom={-15}
      />

      <Suspense fallback={<LoadingScreen />}>
        <RoomContent onLoaded={setBoundingBox} />
      </Suspense>

      <CameraController targetBox={boundingBox} />

      <Environment preset="city" />
    </>
  )
}

export default function App() {
  return (
    <Canvas
      shadows
      camera={{ position: [10, 10, 10], fov: 50 }}
      gl={{
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      }}
      dpr={[1, 2]}>
      <Scene />
    </Canvas>
  )
}

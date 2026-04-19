import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls, useGLTF, Detailed, PerspectiveCamera } from '@react-three/drei'
import { Suspense, useEffect, useRef, useState, useCallback, useMemo } from 'react'
import * as THREE from 'three'

// 内存管理器 - 监控内存占用
class MemoryManager {
  private static instance: MemoryManager
  private maxMemoryMB: number = 150
  private currentLOD: number = 0
  private observers: Set<(lod: number) => void> = new Set()

  static getInstance(): MemoryManager {
    if (!MemoryManager.instance) {
      MemoryManager.instance = new MemoryManager()
    }
    return MemoryManager.instance
  }

  getMaxMemoryMB(): number {
    return this.maxMemoryMB
  }

  getCurrentLOD(): number {
    return this.currentLOD
  }

  setLOD(lod: number) {
    this.currentLOD = lod
    this.observers.forEach(callback => callback(lod))
  }

  subscribe(callback: (lod: number) => void) {
    this.observers.add(callback)
    return () => this.observers.delete(callback)
  }

  estimateMemoryUsage(geometries: THREE.BufferGeometry[]): number {
    let totalBytes = 0
    geometries.forEach(geometry => {
      if (geometry.attributes) {
        Object.values(geometry.attributes).forEach((attr: any) => {
          if (attr.array) {
            totalBytes += attr.array.byteLength
          }
        })
      }
      if (geometry.index) {
        totalBytes += geometry.index.array.byteLength
      }
    })
    return totalBytes / (1024 * 1024) // 转换为MB
  }
}

// 触摸事件管理器 - 修复触摸卡顿问题
class TouchEventManager {
  private isTouching: boolean = false
  private lastTouchTime: number = 0
  private touchThrottleMs: number = 16 // 约60fps

  shouldProcessTouch(): boolean {
    const now = performance.now()
    if (now - this.lastTouchTime < this.touchThrottleMs) {
      return false
    }
    this.lastTouchTime = now
    return true
  }

  setTouching(touching: boolean) {
    this.isTouching = touching
  }

  isUserTouching(): boolean {
    return this.isTouching
  }
}

const touchManager = new TouchEventManager()

// 平滑相机控制组件
function SmoothCameraController({ target, modelCenter }: { target: THREE.Vector3; modelCenter: THREE.Vector3 }) {
  const { camera } = useThree()
  const controlsRef = useRef<any>(null)
  const frameRef = useRef<number>()
  const targetPosition = useRef(new THREE.Vector3())
  const currentPosition = useRef(new THREE.Vector3())

  // 平滑插值函数
  const lerp = (start: number, end: number, t: number) => {
    return start + (end - start) * t
  }

  useEffect(() => {
    if (!controlsRef.current) return

    // 配置OrbitControls以实现平滑移动
    const controls = controlsRef.current
    controls.enableDamping = true
    controls.dampingFactor = 0.05
    controls.enableZoom = true
    controls.zoomSpeed = 0.8
    controls.rotateSpeed = 0.6
    controls.panSpeed = 0.8
    controls.minDistance = 0.5
    controls.maxDistance = 50
    controls.maxPolarAngle = Math.PI / 2 - 0.05 // 防止穿地

    // 触摸事件优化
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN
    }

    // 设置目标点
    controls.target.copy(target)
  }, [target])

  // 平滑动画循环
  useEffect(() => {
    const animate = () => {
      if (controlsRef.current) {
        // 使用更平滑的更新方式
        controlsRef.current.update()
      }
      frameRef.current = requestAnimationFrame(animate)
    }
    frameRef.current = requestAnimationFrame(animate)

    return () => {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current)
      }
    }
  }, [])

  return (
    <OrbitControls
      ref={controlsRef}
      args={[camera]}
      makeDefault
      onStart={() => {
        touchManager.setTouching(true)
      }}
      onEnd={() => {
        touchManager.setTouching(false)
      }}
    />
  )
}

// LOD模型组件 - 根据距离和内存使用不同细节级别
function LODModel({ 
  url, 
  onLoad 
}: { 
  url: string
  onLoad?: (center: THREE.Vector3, size: number) => void 
}) {
  const { scene, nodes, materials } = useGLTF(url)
  const groupRef = useRef<THREE.Group>(null)
  const [currentLOD, setCurrentLOD] = useState(0)
  const memoryManager = useMemo(() => MemoryManager.getInstance(), [])

  // 处理触摸事件节流
  const handlePointerDown = useCallback((e: any) => {
    if (!touchManager.shouldProcessTouch()) {
      e.stopPropagation()
    }
  }, [])

  useEffect(() => {
    // 订阅LOD变化
    const unsubscribe = memoryManager.subscribe(setCurrentLOD)
    return unsubscribe
  }, [memoryManager])

  useEffect(() => {
    if (!scene) return

    // 计算包围盒
    const box = new THREE.Box3().setFromObject(scene)
    const center = new THREE.Vector3()
    const size = new THREE.Vector3()
    box.getCenter(center)
    box.getSize(size)

    const maxSize = Math.max(size.x, size.y, size.z)

    // 调用回调通知相机位置
    onLoad?.(center, maxSize)

    // 估算内存使用并调整LOD
    const geometries: THREE.BufferGeometry[] = []
    scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        if (mesh.geometry) {
          geometries.push(mesh.geometry)
        }
      }
    })

    const memoryMB = memoryManager.estimateMemoryUsage(geometries)
    console.log(`Model memory usage: ${memoryMB.toFixed(2)} MB`)

    // 根据内存使用情况调整LOD
    if (memoryMB > 100) {
      memoryManager.setLOD(2) // 低细节
    } else if (memoryMB > 50) {
      memoryManager.setLOD(1) // 中细节
    } else {
      memoryManager.setLOD(0) // 高细节
    }

    return () => {
      // 清理资源
      geometries.forEach(g => g.dispose())
      Object.values(materials).forEach((m: any) => {
        if (m.map) m.map.dispose()
        m.dispose()
      })
    }
  }, [scene, materials, onLoad, memoryManager])

  // 创建简化版本的LOD模型
  const createLODLevels = () => {
    const levels: JSX.Element[] = []
    
    // LOD 0: 原始模型 (高细节)
    levels.push(
      <primitive 
        key="lod0" 
        object={scene.clone()} 
        visible={currentLOD === 0}
        onPointerDown={handlePointerDown}
      />
    )

    // LOD 1: 中等细节
    const mediumDetailScene = scene.clone()
    mediumDetailScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        if (mesh.geometry) {
          // 简化几何体
          const modifier = (mesh.geometry as any).attributes
          if (modifier && modifier.position) {
            // 使用decimation简化（这里用缩放代替实际简化）
            mesh.scale.setScalar(0.98)
          }
        }
      }
    })
    levels.push(
      <primitive 
        key="lod1" 
        object={mediumDetailScene} 
        visible={currentLOD === 1}
        onPointerDown={handlePointerDown}
      />
    )

    // LOD 2: 低细节 (简化表示)
    const lowDetailScene = scene.clone()
    lowDetailScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        if (mesh.geometry) {
          mesh.scale.setScalar(0.95)
          // 降低材质复杂度
          if ((mesh.material as THREE.Material).isMaterial) {
            const mat = mesh.material as THREE.MeshStandardMaterial
            if (mat.map) {
              mat.map = null
            }
          }
        }
      }
    })
    levels.push(
      <primitive 
        key="lod2" 
        object={lowDetailScene} 
        visible={currentLOD >= 2}
        onPointerDown={handlePointerDown}
      />
    )

    return levels
  }

  return (
    <Detailed ref={groupRef} distances={[0, 10, 20]}>
      {createLODLevels()}
    </Detailed>
  )
}

// 场景组件
function Scene() {
  const [modelCenter, setModelCenter] = useState(new THREE.Vector3(0, 0, 0))
  const [cameraTarget, setCameraTarget] = useState(new THREE.Vector3(0, 0, 0))
  const [isLoading, setIsLoading] = useState(true)
  const { camera } = useThree()

  // 处理模型加载完成
  const handleModelLoad = useCallback((center: THREE.Vector3, size: number) => {
    setModelCenter(center)
    setCameraTarget(center)
    
    // 设置相机位置以聚焦模型
    const distance = size * 1.5
    camera.position.set(
      center.x + distance,
      center.y + distance * 0.5,
      center.z + distance
    )
    camera.lookAt(center)
    camera.updateProjectionMatrix()
    
    setIsLoading(false)
  }, [camera])

  // 内存监控
  useEffect(() => {
    const interval = setInterval(() => {
      if ('memory' in performance) {
        const memory = (performance as any).memory
        if (memory) {
          const usedMB = memory.usedJSHeapSize / (1024 * 1024)
          const totalMB = memory.totalJSHeapSize / (1024 * 1024)
          console.log(`Memory: ${usedMB.toFixed(2)}MB / ${totalMB.toFixed(2)}MB`)
          
          // 如果接近限制，强制降低LOD
          if (usedMB > 140) {
            MemoryManager.getInstance().setLOD(2)
          }
        }
      }
    }, 5000)

    return () => clearInterval(interval)
  }, [])

  return (
    <>
      {/* 灯光设置 */}
      <ambientLight intensity={0.5} />
      <directionalLight 
        position={[10, 10, 5]} 
        intensity={1}
        castShadow
        shadow-mapSize={[2048, 2048]}
      />
      <pointLight position={[-10, -10, -10]} intensity={0.5} />

      {/* 模型 */}
      <LODModel 
        url="/farm.gltf" 
        onLoad={handleModelLoad}
      />

      {/* 平滑相机控制 */}
      <SmoothCameraController target={cameraTarget} modelCenter={modelCenter} />

      {/* 加载指示器 */}
      {isLoading && (
        <mesh position={[0, 0, 0]}>
          <sphereGeometry args={[0.5, 16, 16]} />
          <meshBasicMaterial color="salmon" wireframe />
        </mesh>
      )}

      {/* 地面 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[50, 50]} />
        <meshStandardMaterial color="#f0f0f0" />
      </mesh>

      {/* 网格辅助 */}
      <gridHelper args={[50, 50, '#cccccc', '#e5e5e5']} />
    </>
  )
}

// 主应用组件
export default function RoomPlanner() {
  return (
    <div 
      className="room-planner-container" 
      style={{ 
        width: '100%', 
        height: '100vh',
        touchAction: 'none', // 关键：禁用默认触摸行为
        userSelect: 'none',
        WebkitUserSelect: 'none'
      }}
    >
      <Canvas
        shadows
        gl={{ 
          antialias: true, 
          alpha: false,
          powerPreference: 'high-performance',
          stencil: false,
          depth: true
        }}
        camera={{ 
          position: [5, 5, 5], 
          fov: 50,
          near: 0.1,
          far: 100
        }}
        dpr={[1, 2]} // 限制DPR以控制内存
        onCreated={({ gl }) => {
          // 优化渲染器设置
          gl.setPixelRatio(Math.min(window.devicePixelRatio, 2))
          gl.shadowMap.enabled = true
          gl.shadowMap.type = THREE.PCFSoftShadowMap
          
          // 移动端优化
          const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
            navigator.userAgent
          )
          if (isMobile) {
            gl.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
          }
        }}
        style={{ touchAction: 'none' }}
      >
        <Suspense fallback={null}>
          <Scene />
        </Suspense>
      </Canvas>

      {/* UI 覆盖层 */}
      <div 
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          background: 'rgba(0,0,0,0.7)',
          color: 'white',
          padding: '10px 15px',
          borderRadius: 8,
          fontSize: 12,
          pointerEvents: 'none',
          fontFamily: 'monospace'
        }}
      >
        <div>3D Room Planner</div>
        <div style={{ fontSize: 10, opacity: 0.8, marginTop: 4 }}>
          触摸拖拽旋转 | 双指缩放
        </div>
      </div>
    </div>
  )
}

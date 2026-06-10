import { useEffect } from 'react'
import { useProgress } from '@react-three/drei'

export function Loader({ onLoaded }) {
  const { progress, active } = useProgress()

  useEffect(() => {
    if (progress === 100 && !active) {
      const id = setTimeout(() => onLoaded(), 600)
      return () => clearTimeout(id)
    }
  }, [progress, active, onLoaded])

  return (
    <div className={`loading-screen ${progress === 100 && !active ? 'loading-screen--done' : ''}`}>
      <span className="loading-screen__text">Burj Khalifa</span>
      <div className="loading-screen__bar-track">
        <div
          className="loading-screen__bar-fill"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  )
}

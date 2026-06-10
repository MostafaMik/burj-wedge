import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// No StrictMode — it double-mounts components, which destroys
// the WebGL context in R3F and causes "Context Lost" crashes.
createRoot(document.getElementById('root')).render(<App />)

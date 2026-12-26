const env = import.meta.env

/** "live" sends Research to the Python engine. Anything else is demo. */
export const isLive = env.VITE_DATA_MODE === 'live'
export const engineUrl = isLive ? env.VITE_ENGINE_URL || 'http://localhost:8000' : '/engine'
export const backendUrl = (!isLive ? '' : env.VITE_API_URL) || '/api'
/** True while Shreyash's backend is not connected. The fake API then answers. */
export const isSimulated = backendUrl === '/api'

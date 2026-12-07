import { createContext, useContext, useRef, useState, type ReactNode } from "react"

const ToastContext = createContext<(message: string) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("")
  const [show, setShow] = useState(false)
  const timer = useRef(0)
  const push = (next: string) => {
    setMessage(next)
    setShow(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setShow(false), 1500)
  }
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toast" role="status" aria-live="polite" data-show={show ? "true" : "false"}>
        {message}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}

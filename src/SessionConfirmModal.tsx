type SessionConfirmModalProps = {
  title: string
  description: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}

export default function SessionConfirmModal({
  title,
  description,
  confirmLabel,
  onCancel,
  onConfirm,
}: SessionConfirmModalProps) {
  return (
    <div
      className="session-confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <section
        className="session-confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-confirm-title"
      >
        <span>SESSION CONTROL</span>
        <h2 id="session-confirm-title">{title}</h2>
        <p>{description}</p>
        <div>
          <button onClick={onCancel}>Cancel</button>
          <button onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  )
}
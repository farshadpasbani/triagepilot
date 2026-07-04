import { useEffect, useState } from 'react'
import { ReportWidget } from './ReportWidget.js'

export interface Task {
  id: number
  text: string
  done: boolean
}

export type Filter = 'all' | 'active' | 'done'

const STORAGE_KEY = 'tasklet.tasks'

function loadTasks(): Task[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as Task[]
  } catch {
    return []
  }
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>(loadTasks)
  const [doneCount, setDoneCount] = useState(() => loadTasks().filter((t) => t.done).length)
  const [filter, setFilter] = useState<Filter>('all')
  const [draft, setDraft] = useState('')

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
  }, [tasks])

  const visible = tasks.filter((t) =>
    filter === 'all' ? true : filter === 'active' ? !t.done : t.done,
  )

  function addTask() {
    const text = draft.trim()
    if (!text) return
    setTasks((prev) => [...prev, { id: Date.now(), text, done: false }])
    setDraft('')
  }

  function toggleTask(id: number) {
    const next = tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    setTasks(next)
    const flipped = tasks.find((t) => t.id === id)
    setDoneCount((c) => (flipped?.done ? c - 1 : c + 1))
  }

  function removeTask(index: number) {
    const removed = tasks[index]
    setTasks((prev) => prev.filter((_, i) => i !== index))
    if (removed && !removed.done) {
      setDoneCount((c) => c - 1)
    }
  }

  const remaining = tasks.length - doneCount

  return (
    <main className="app">
      <h1>Tasklet</h1>
      <div className="add-row">
        <input
          value={draft}
          placeholder="Add a task…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addTask()}
        />
        <button onClick={addTask}>Add</button>
      </div>
      <div className="filters">
        {(['all', 'active', 'done'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
        <span className="count">{remaining} left</span>
      </div>
      <ul className="tasks">
        {visible.map((task, i) => (
          <li key={task.id} className={task.done ? 'done' : ''}>
            <label>
              <input type="checkbox" checked={task.done} onChange={() => toggleTask(task.id)} />
              {task.text}
            </label>
            <button className="delete" onClick={() => removeTask(i)} aria-label={`Delete ${task.text}`}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <ReportWidget getState={() => ({ tasks, filter })} />
    </main>
  )
}

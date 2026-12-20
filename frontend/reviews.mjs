import { randomUUID } from 'node:crypto'
import * as Y from 'yjs'

// Keep discussion outside the editable Yjs document. Only the server sets authors,
// status and timestamps, and only it can commit a suggested change.
export function reviews(db, save, history) {
  db.exec(`CREATE TABLE IF NOT EXISTS reviews (
    room TEXT, id TEXT, file TEXT, closed INTEGER, body TEXT,
    PRIMARY KEY(room,id)
  )`)
  const list = db.prepare('SELECT body FROM reviews WHERE room=? ORDER BY rowid DESC')
  const find = db.prepare('SELECT body FROM reviews WHERE room=? AND id=?')
  const remove = db.prepare('DELETE FROM reviews WHERE room=? AND file=?')
  const store = db.prepare(`INSERT INTO reviews VALUES (?,?,?,?,?)
    ON CONFLICT(room,id) DO UPDATE SET closed=excluded.closed, body=excluded.body`)
  const members = db.prepare(`SELECT username FROM members JOIN accounts ON accounts.id=members.account
    WHERE members.roomCode=? ORDER BY username`)

  function recipients(code, room) {
    const accounts = members.all(code)
    return accounts.length ? accounts.map(a => '@' + a.username) : [...room.peers].map(p => p.name)
  }
  function persist(code, thread) {
    store.run(code, thread.id, thread.file, Number(thread.status !== 'open'), JSON.stringify(thread))
  }
  function apply(room, ws, thread) {
    const text = room.doc.getText(thread.file)
    const locate = pos => Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(pos), room.doc)
    const start = locate(thread.first), end = locate(thread.last)
    if (start?.type !== text || end?.type !== text ||
        text.toString().slice(start.index, end.index) !== thread.quote) {
      return 'The selected code changed. Review the current file and create a new suggestion.'
    }
    if (text.length - thread.quote.length + thread.suggestion.length > 262144) return 'File size limit reached.'
    const previous = new Map(room.files.map(f => [f.id, room.doc.getText(f.id).toString()]))
    const backup = Y.encodeStateAsUpdate(room.doc)
    const before = Y.encodeStateVector(room.doc)
    db.exec('BEGIN')
    try {
      room.doc.transact(() => {
        text.delete(start.index, thread.quote.length)
        if (thread.suggestion) text.insert(start.index, thread.suggestion)
      })
      const snapshot = Y.encodeStateAsUpdate(room.doc)
      if (snapshot.length > 1024 * 1024) throw Error('Project size limit reached.')
      save.run(snapshot, ws.code)
      ws.burst = null
      history.record(ws.code, room, ws, previous)
      ws.burst = null
      persist(ws.code, thread)
      db.exec('COMMIT')
    } catch {
      if (db.isTransaction) db.exec('ROLLBACK')
      room.doc.destroy()
      room.doc = new Y.Doc()
      for (const f of room.files) room.doc.getText(f.id)
      Y.applyUpdate(room.doc, backup)
      return 'Could not save the suggestion. Check project size and storage.'
    }
    return Y.encodeStateAsUpdate(room.doc, before)
  }

  function handle(room, ws, msg, broadcast) {
    const { code, name } = ws
    const fail = message => ws.send(JSON.stringify({ type: 'review-error', message }))
    if (msg.action === 'recipients') {
      ws.send(JSON.stringify({type:'recipients', names:recipients(code, room)}))
      return
    }
    const now = Date.now()
    const body = typeof msg.body === 'string' && msg.body.length <= 700 && msg.body.trim()
    const assignee = msg.assignee
    if (['create','assign'].includes(msg.action) && assignee !== '' && !recipients(code, room).includes(assignee))
      return fail('Choose an available teammate.')
    let thread, removed
    if (msg.action === 'create') {
      const {file, start, quote, suggestion} = msg
      if (!room.files.some(f => f.id === file)) return fail('File no longer exists.')
      if (!body || !Number.isInteger(start) || start < 0 || typeof quote !== 'string' || !quote || quote.length > 1500 ||
          (suggestion !== null && (typeof suggestion !== 'string' || suggestion.length > 1500 || suggestion === quote || suggestion.includes('\r'))))
        return fail('Check the comment, selected code and replacement.')
      const text = room.doc.getText(file)
      const end = start + quote.length
      const content = text.toString()
      if (content.slice(start, end) !== quote || /[\uDC00-\uDFFF]/.test(content[start]) || /[\uDC00-\uDFFF]/.test(content[end]))
        return fail('Selection changed. Select the code again.')
      const first = Y.createRelativePositionFromTypeIndex(text, start)
      const last = Y.createRelativePositionFromTypeIndex(text, end, -1)
      if (JSON.stringify([first,last]) !== msg.anchor) return fail('Selection changed. Select the code again.')
      thread = { id: randomUUID(), file, first, last, quote, suggestion, assignee,
        status:'open', author:name, time:now, body, replies:[] }
      if (db.prepare('SELECT count(*) AS n FROM reviews WHERE room=?').get(code).n >= 80) {
        removed = db.prepare('SELECT id FROM reviews WHERE room=? AND closed=1 ORDER BY rowid LIMIT 1').get(code)?.id
        if (!removed) return fail('Resolve a thread before opening more. This room has 80 open threads.')
      }
    } else {
      const row = typeof msg.id === 'string' && find.get(code, msg.id)
      if (!row) return fail('Thread no longer exists.')
      thread = JSON.parse(row.body)
      if (msg.action === 'reply') {
        if (!body || thread.replies.length >= 12) return fail('Use a nonempty reply. Threads hold up to 12 replies.')
        thread.replies.push({author:name, time:now, body})
      } else {
        if (ws.role === 'viewer') return fail('An editor must manage or apply reviews.')
        if (msg.action === 'reopen' && thread.status === 'resolved') {
          thread.status = 'open'
          delete thread.closedBy
        } else if (thread.status !== 'open') return fail('This thread is already closed.')
        else if (msg.action === 'assign') thread.assignee = assignee
        else if (msg.action === 'resolve' || (msg.action === 'apply' && thread.suggestion !== null)) {
          thread.status = msg.action === 'apply' ? 'applied' : 'resolved'
          thread.closedBy = name
        } else return fail('Invalid review action.')
      }
    }
    if (msg.action === 'apply') {
      const update = apply(room, ws, thread)
      if (typeof update === 'string') return fail(update)
      broadcast(update)
    } else {
      db.exec('BEGIN')
      try {
        if (removed) db.prepare('DELETE FROM reviews WHERE room=? AND id=?').run(code,removed)
        persist(code, thread)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
    broadcast({type:'review', thread, removed})
    ws.send(JSON.stringify({type:'review-saved', action:msg.action, id:thread.id}))
  }
  return { remove, handle, list: code => list.all(code).map(row => JSON.parse(row.body)) }
}

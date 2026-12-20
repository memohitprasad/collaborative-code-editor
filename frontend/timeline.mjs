import { deflateRawSync, inflateRawSync } from 'node:zlib'

// Only the project database owns revisions. Clients cannot supply authors or timestamps.
export function timeline(app, db, user, roleFor) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, file TEXT NOT NULL,
      author TEXT NOT NULL, time INTEGER NOT NULL, body BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS revisions_room ON revisions(room,file,id)
  `)
  const add = db.prepare('INSERT INTO revisions(room,file,author,time,body) VALUES (?,?,?,?,?)')
  const last = db.prepare('SELECT id,author,time FROM revisions WHERE room=? AND file=? ORDER BY id DESC LIMIT 1')
  const merge = db.prepare('UPDATE revisions SET time=?,body=? WHERE id=?')
  const remove = db.prepare('DELETE FROM revisions WHERE room=? AND file=?')
  const prune = db.prepare(`DELETE FROM revisions WHERE id IN (
    SELECT id FROM (SELECT id, row_number() OVER w AS position, sum(length(body)) OVER w AS bytes
      FROM revisions WHERE room=? WINDOW w AS (ORDER BY id DESC))
    WHERE position>240 OR bytes>8388608)`)

  function record(code, room, editor, previous) {
    const now = Date.now()
    let changed = false
    for (const {id} of room.files) {
      const content = room.doc.getText(id).toString()
      if (previous.get(id) === content) continue
      const recent = last.get(code,id)
      if (!recent) add.run(code,id,'Starting version',now-1,deflateRawSync(previous.get(id)))
      const body = deflateRawSync(content, {level:1})
      // Preserve pauses and author changes. Bound a continuous typing burst as well.
      if (recent && recent.author === editor.name && now-recent.time < 1200 &&
          editor.burst === recent.id && now-editor.began < 4000) {
        merge.run(now,body,recent.id)
      } else {
        editor.burst = add.run(code,id,editor.name,now,body).lastInsertRowid
        editor.began = now
      }
      changed = true
    }
    if (changed) prune.run(code)
  }

  app.get('/api/v1/rooms/:code/history/:file', (req,res) => {
    const {code,file} = req.params
    if (!roleFor(code,user(req))) return res.sendStatus(403)
    if (!db.prepare('SELECT 1 FROM files WHERE roomCode=? AND id=?').get(code,file)) return res.sendStatus(404)
    const rows = db.prepare('SELECT id,author,time,body FROM revisions WHERE room=? AND file=? ORDER BY id DESC').all(code,file)
    const frames = []
    let size = 0
    for (const {id,author,time,body} of rows) {
      const text = inflateRawSync(body).toString()
      size += text.length
      if (size > 2000000) break
      frames.push({id,author,time,text})
    }
    res.json(frames.reverse())
  })
  return {record, remove}
}

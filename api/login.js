// POST /api/login: mencatat bahwa seorang murid masuk (kelas, nomor absen, nama opsional).
import { createHandlers } from '../server/handlers.js';

const handlers = createHandlers();
export default function handler(req, res) {
  return handlers.login(req, res);
}

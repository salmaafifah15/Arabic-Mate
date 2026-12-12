// GET /api/logins: daftar murid yang pernah masuk. Wajib header x-admin-key sama dengan env ADMIN_KEY.
import { createHandlers } from '../server/handlers.js';

const handlers = createHandlers();
export default function handler(req, res) {
  return handlers.logins(req, res);
}

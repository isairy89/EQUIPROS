import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const esProduccion = process.env.NODE_ENV === 'production';
const DEV_FALLBACK_SECRET = 'equiproci-dev-secret-solo-para-desarrollo-local';

function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password.trim()).digest('hex');
}

/** Compara en tiempo constante para no revelar por la demora cuántos caracteres coinciden. */
function igualSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

let avisoSecretoCorto = false;

function getJwtSecret(): string | null {
  const secreto = process.env.AUTH_JWT_SECRET?.trim();
  if (secreto && secreto !== DEV_FALLBACK_SECRET) {
    if (secreto.length < 32 && esProduccion && !avisoSecretoCorto) {
      avisoSecretoCorto = true;
      console.warn('Aviso de seguridad: AUTH_JWT_SECRET tiene menos de 32 caracteres; use uno más largo.');
    }
    return secreto;
  }
  // En producción nunca se usa el secreto de desarrollo: cualquiera podría leerlo en GitHub y fabricar sesiones.
  return esProduccion ? null : DEV_FALLBACK_SECRET;
}

// Credenciales configuradas en variables de entorno.
export function authIsConfigured(): boolean {
  const username = process.env.AUTH_USERNAME;
  const hash = process.env.AUTH_PASSWORD_HASH;
  return Boolean(username && username.trim() !== '' && hash && hash.trim() !== '');
}

/**
 * En producción el acceso queda CERRADO si falta usuario, contraseña o secreto.
 * Solo en desarrollo local se permite entrar sin configurar nada.
 */
function accesoAbiertoDeDesarrollo(): boolean {
  return !esProduccion && !authIsConfigured();
}

function configuracionIncompleta(): boolean {
  return esProduccion && (!authIsConfigured() || !getJwtSecret());
}

const MENSAJE_SIN_CONFIG =
  'El acceso al sistema no está configurado en el servidor. El administrador debe definir AUTH_USERNAME, AUTH_PASSWORD_HASH y AUTH_JWT_SECRET.';

// ---- Límite de intentos de inicio de sesión (por IP) ----
const MAX_INTENTOS = 5;
const VENTANA_MS = 15 * 60 * 1000;
const intentosFallidos = new Map<string, { cuenta: number; desde: number }>();

function ipDe(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'desconocida';
}

function bloqueado(ip: string): number {
  const r = intentosFallidos.get(ip);
  if (!r) return 0;
  const restante = r.desde + VENTANA_MS - Date.now();
  if (restante <= 0) {
    intentosFallidos.delete(ip);
    return 0;
  }
  return r.cuenta >= MAX_INTENTOS ? restante : 0;
}

function registrarFallo(ip: string): void {
  const r = intentosFallidos.get(ip);
  if (!r || r.desde + VENTANA_MS < Date.now()) intentosFallidos.set(ip, { cuenta: 1, desde: Date.now() });
  else r.cuenta++;
  if (intentosFallidos.size > 10000) intentosFallidos.clear(); // evita crecer sin límite
}

export function login(req: Request, res: Response): void {
  if (configuracionIncompleta()) {
    res.status(503).json({ error: MENSAJE_SIN_CONFIG });
    return;
  }

  const ip = ipDe(req);
  const espera = bloqueado(ip);
  if (espera > 0) {
    const minutos = Math.ceil(espera / 60000);
    res.status(429).json({ error: `Demasiados intentos fallidos. Espere ${minutos} minuto(s) e intente de nuevo.` });
    return;
  }

  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    res.status(400).json({ error: 'Usuario y contraseña requeridos' });
    return;
  }

  let isMatch: boolean;
  if (authIsConfigured()) {
    const envUsername = process.env.AUTH_USERNAME as string;
    const envHash = (process.env.AUTH_PASSWORD_HASH as string).trim().toLowerCase();
    // Se evalúan ambas comparaciones siempre, para no revelar si el usuario existe.
    const usuarioOk = igualSeguro(username, envUsername);
    const claveOk = igualSeguro(hashPassword(password), envHash);
    isMatch = usuarioOk && claveOk;
  } else {
    // Solo en desarrollo local (en producción ya se cortó arriba): admin/admin123.
    isMatch = username === 'admin' && password === 'admin123';
  }

  if (!isMatch) {
    registrarFallo(ip);
    res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    return;
  }

  intentosFallidos.delete(ip);
  const token = jwt.sign({ sub: username, role: 'admin' }, getJwtSecret() as string, {
    algorithm: 'HS256',
    expiresIn: '12h',
  });
  res.json({
    token,
    user: { username, role: 'admin', name: 'Administrador EQUIPROCI' },
  });
}

export function logout(req: Request, res: Response): void {
  // Los JWT son sin estado; el cliente descarta el token. Nada que invalidar en el servidor.
  res.json({ success: true, message: 'Sesión cerrada correctamente' });
}

// Verifica un token de sesión (usado tanto por el middleware Bearer como por SSE, que no puede enviar headers).
export function verifySessionToken(token: string | undefined | null): { sub: string; role: string } | null {
  if (accesoAbiertoDeDesarrollo()) {
    return { sub: 'admin', role: 'admin' };
  }
  const secreto = getJwtSecret();
  if (!token || !secreto) return null;
  try {
    // Solo se acepta HS256: evita tokens con algoritmo "none" u otros.
    return jwt.verify(token, secreto, { algorithms: ['HS256'] }) as { sub: string; role: string };
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (configuracionIncompleta()) {
    res.status(503).json({ error: MENSAJE_SIN_CONFIG });
    return;
  }
  if (accesoAbiertoDeDesarrollo()) {
    (req as any).session = { sub: 'admin', role: 'admin' };
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticación requerida' });
    return;
  }

  const session = verifySessionToken(authHeader.substring(7));
  if (!session) {
    res.status(401).json({ error: 'Su sesión expiró o no es válida. Inicie sesión de nuevo.' });
    return;
  }
  (req as any).session = session;
  next();
}

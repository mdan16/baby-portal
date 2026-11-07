// パスキーの登録とログイン（docs/design.md 5.1 / 5.1.1）
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type postgres from 'postgres';
import { createSession, deleteExpired } from './session.ts';
import { randomToken, sha256hex } from './tokens.ts';

export type RelyingParty = { id: string; name: string; origin: string };
export type AuthDeps = { sql: postgres.Sql; rp: RelyingParty; now: Date };

export type AuthErrorCode =
  | 'invite_invalid'
  | 'challenge_invalid'
  | 'verification_failed'
  | 'unknown_credential'
  | 'invite_already_used';

// 画面には code に応じた短い文言だけを出す。ログにも code だけを出す
export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode) {
    super(code);
  }
}

const CHALLENGE_MS = 5 * 60_000;

export function relyingParty(origin: string): RelyingParty {
  return { id: new URL(origin).hostname, name: '子育てポータル', origin };
}

type Invite = { token_hash: string; user_id: number; name: string; display_name: string };

async function findInvite(sql: postgres.Sql | postgres.TransactionSql, tokenHash: string, now: Date): Promise<Invite | null> {
  const [row] = await sql<Invite[]>`
    select i.token_hash, i.user_id, u.name, u.display_name
    from app.invites i join app.users u on u.id = i.user_id
    where i.token_hash = ${tokenHash} and i.used_at is null and i.expires_at > ${now} and u.disabled_at is null
  `;
  return row ?? null;
}

// 招待画面の表示用（招待が使えなければ null）
export async function inviteUser(deps: AuthDeps, inviteToken: string): Promise<{ displayName: string } | null> {
  const invite = await findInvite(deps.sql, sha256hex(inviteToken), deps.now);
  return invite ? { displayName: invite.display_name } : null;
}

async function saveChallenge(
  sql: postgres.Sql,
  purpose: 'register' | 'login',
  challenge: string,
  inviteTokenHash: string | null,
  now: Date,
): Promise<string> {
  const token = randomToken();
  await sql`
    insert into app.auth_challenges (id, purpose, challenge, invite_token_hash, created_at, expires_at)
    values (${sha256hex(token)}, ${purpose}, ${challenge}, ${inviteTokenHash}, ${now}, ${new Date(now.getTime() + CHALLENGE_MS)})
  `;
  return token;
}

// チャレンジは1回限り。検証の前に消す
async function takeChallenge(
  sql: postgres.Sql | postgres.TransactionSql,
  purpose: 'register' | 'login',
  challengeToken: string,
  now: Date,
): Promise<{ challenge: string; invite_token_hash: string | null }> {
  const [row] = await sql<{ challenge: string; invite_token_hash: string | null; expires_at: Date }[]>`
    delete from app.auth_challenges where id = ${sha256hex(challengeToken)} and purpose = ${purpose}
    returning challenge, invite_token_hash, expires_at
  `;
  if (!row || row.expires_at <= now) throw new AuthError('challenge_invalid');
  return row;
}

export async function startRegistration(
  deps: AuthDeps,
  inviteToken: string,
): Promise<{ options: PublicKeyCredentialCreationOptionsJSON; challengeToken: string }> {
  const { sql, rp, now } = deps;
  const tokenHash = sha256hex(inviteToken);
  const invite = await findInvite(sql, tokenHash, now);
  if (!invite) throw new AuthError('invite_invalid');
  const existing = await sql<{ id: string; transports: string[] }[]>`
    select id, transports from app.passkeys where user_id = ${invite.user_id} and revoked_at is null
  `;
  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userName: invite.name,
    userDisplayName: invite.display_name,
    userID: new TextEncoder().encode(`baby-portal-user-${invite.user_id}`),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const challengeToken = await saveChallenge(sql, 'register', options.challenge, tokenHash, now);
  return { options, challengeToken };
}

export async function finishRegistration(
  deps: AuthDeps,
  challengeToken: string,
  response: RegistrationResponseJSON,
  userAgent: string | null,
): Promise<{ sessionToken: string; userId: number }> {
  const { sql, rp, now } = deps;
  const challenge = await takeChallenge(sql, 'register', challengeToken, now);
  if (!challenge.invite_token_hash) throw new AuthError('challenge_invalid');
  const invite = await findInvite(sql, challenge.invite_token_hash, now);
  if (!invite) throw new AuthError('invite_invalid');

  let verified;
  try {
    verified = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: true,
    });
  } catch {
    throw new AuthError('verification_failed');
  }
  if (!verified.verified) throw new AuthError('verification_failed');
  const info = verified.registrationInfo;

  return sql.begin(async (tx) => {
    // 同じ招待が同時に使われても、1回だけ成功させる
    const used = await tx`
      update app.invites set used_at = ${now} where token_hash = ${invite.token_hash} and used_at is null
    `;
    if (used.count === 0) throw new AuthError('invite_already_used');
    await tx`
      insert into app.passkeys (id, user_id, public_key, counter, transports, device_type, backed_up, device_label, created_at)
      values (${info.credential.id}, ${invite.user_id}, ${Buffer.from(info.credential.publicKey)}, ${info.credential.counter},
              ${info.credential.transports ?? []}, ${info.credentialDeviceType}, ${info.credentialBackedUp},
              ${deviceLabel(userAgent)}, ${now})
    `;
    const sessionToken = await createSession(tx, invite.user_id, userAgent, now);
    return { sessionToken, userId: invite.user_id };
  });
}

export async function startLogin(
  deps: AuthDeps,
): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; challengeToken: string }> {
  const { sql, rp, now } = deps;
  await deleteExpired(sql, now);
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: 'required' });
  const challengeToken = await saveChallenge(sql, 'login', options.challenge, null, now);
  return { options, challengeToken };
}

export async function finishLogin(
  deps: AuthDeps,
  challengeToken: string,
  response: AuthenticationResponseJSON,
  userAgent: string | null,
): Promise<{ sessionToken: string; userId: number }> {
  const { sql, rp, now } = deps;
  const challenge = await takeChallenge(sql, 'login', challengeToken, now);
  const [passkey] = await sql<{ id: string; user_id: number; public_key: Buffer; counter: number; transports: string[] }[]>`
    select p.id, p.user_id, p.public_key, p.counter, p.transports
    from app.passkeys p join app.users u on u.id = p.user_id
    where p.id = ${response.id} and p.revoked_at is null and u.disabled_at is null
  `;
  if (!passkey) throw new AuthError('unknown_credential');

  let verified;
  try {
    verified = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      credential: {
        id: passkey.id,
        publicKey: new Uint8Array(passkey.public_key),
        counter: Number(passkey.counter),
        transports: passkey.transports,
      },
      requireUserVerification: true,
    });
  } catch {
    throw new AuthError('verification_failed');
  }
  if (!verified.verified) throw new AuthError('verification_failed');

  return sql.begin(async (tx) => {
    await tx`
      update app.passkeys set counter = ${verified.authenticationInfo.newCounter}, last_used_at = ${now}
      where id = ${passkey.id}
    `;
    const sessionToken = await createSession(tx, passkey.user_id, userAgent, now);
    return { sessionToken, userId: passkey.user_id };
  });
}

// 端末の一覧に出す名前（例：iPhone / Safari）
export function deviceLabel(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const device = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Macintosh/.test(userAgent)
          ? 'Mac'
          : /Windows/.test(userAgent)
            ? 'Windows'
            : null;
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /(Chrome|CriOS)\//.test(userAgent)
      ? 'Chrome'
      : /(Firefox|FxiOS)\//.test(userAgent)
        ? 'Firefox'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : null;
  const label = [device, browser].filter(Boolean).join(' / ');
  return label || null;
}

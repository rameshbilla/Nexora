import { Profile } from '../../shared/models/domain';
import { BlockedInfo } from './account-blocked';
import { AuthIdentifier } from './identifier';

export interface AuthSession {
  userId: string;
  /** '' for accounts created with a mobile number. */
  email: string;
  /** E.164 mobile number, or '' for email accounts. */
  phone: string;
  emailConfirmed: boolean;
  /** Set when the super admin created or reset the account: choose a new password first. */
  mustChangePassword?: boolean;
  /** app_metadata.role is 'super_admin' (set only on the server). */
  superAdmin?: boolean;
}

export type SignUpResult = { status: 'signed_in'; session: AuthSession } | { status: 'verify_otp'; to: AuthIdentifier };

/** Why a one-time code was sent: to confirm a new account, or to sign in without a password. */
export type OtpPurpose = 'signup' | 'login';

/** Sign-up / sign-in events recorded for the admin console (never the code itself). */
export type AuthEventName = 'signup_started' | 'otp_sent' | 'otp_resent' | 'otp_verified' | 'otp_failed' | 'signed_in' | 'sign_in_failed' | 'signed_out';

export interface AuthEvent {
  event: AuthEventName;
  channel: AuthIdentifier['kind'] | 'google';
  identifier: string | null;
  /** Short reason, e.g. the error code of a failed attempt. */
  detail?: string | null;
}

/** What the auth server has switched on (from its public settings). */
export interface AuthCapabilities {
  /** Mobile number sign-up / sign-in by SMS code. */
  phone: boolean;
  /** New email accounts must enter a code before they can use the app. */
  emailNeedsCode: boolean;
}

/** Authentication provider. SupabaseAuthBackend in production, DevAuthBackend in development. */
export abstract class AuthBackend {
  abstract currentSession(): Promise<AuthSession | null>;
  abstract onChange(cb: (s: AuthSession | null) => void): () => void;
  /** Creates the account. A code is sent to the email / mobile to confirm it (status `verify_otp`). */
  abstract signUp(fullName: string, id: AuthIdentifier, password: string): Promise<SignUpResult>;
  abstract signIn(id: AuthIdentifier, password: string): Promise<AuthSession>;
  /** Sign-in with the mobile number an owner registered for a customer (E.164). */
  abstract signInMobile(mobile: string, password: string): Promise<AuthSession>;
  /** Sends (or re-sends) a one-time code. `login` never creates an account. */
  abstract sendOtp(id: AuthIdentifier, purpose: OtpPurpose): Promise<void>;
  abstract verifyOtp(id: AuthIdentifier, code: string, purpose: OtpPurpose): Promise<AuthSession>;
  /** Which sign-up methods are available right now. Assumes everything is on when it cannot tell. */
  abstract capabilities(): Promise<AuthCapabilities>;
  /** Records a sign-up / sign-in event for the admin console. Never throws. */
  abstract logEvent(e: AuthEvent): Promise<void>;
  /** Google sign-in using an ID token obtained from Android Credential Manager. */
  abstract signInWithGoogleIdToken(idToken: string, nonce: string): Promise<AuthSession>;
  abstract sendPasswordReset(email: string): Promise<void>;
  /** Completes sign-in from an email link opened in the app. Returns null when the link has no code. */
  abstract handleAuthRedirect(url: string): Promise<AuthSession | null>;
  /** Sets a new password and clears the "must change password" flag. */
  abstract updatePassword(newPassword: string): Promise<void>;
  abstract signOut(): Promise<void>;
  abstract loadProfile(userId: string): Promise<Profile | null>;
  abstract updateProfile(userId: string, patch: Partial<Pick<Profile, 'full_name' | 'avatar_path'>>): Promise<Profile>;
}

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'phone_not_confirmed'
  | 'weak_password'
  | 'email_taken'
  | 'phone_taken'
  | 'invalid_otp'
  | 'no_account'
  | 'otp_unavailable'
  | 'account_blocked'
  | 'rate_limited'
  | 'network'
  | 'unknown';

export class AuthError extends Error {
  constructor(
    message: string,
    readonly code: AuthErrorCode,
    /** With 'account_blocked': the reason and the owner's contact. */
    readonly blocked: BlockedInfo | null = null,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

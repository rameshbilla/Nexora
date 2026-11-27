import { Profile } from '../../shared/models/domain';

export interface AuthSession {
  userId: string;
  email: string;
  emailConfirmed: boolean;
}

export type SignUpResult = { status: 'signed_in'; session: AuthSession } | { status: 'confirm_email' };

/** Authentication provider. SupabaseAuthBackend in production, DevAuthBackend in development. */
export abstract class AuthBackend {
  abstract currentSession(): Promise<AuthSession | null>;
  abstract onChange(cb: (s: AuthSession | null) => void): () => void;
  abstract signUp(fullName: string, email: string, password: string): Promise<SignUpResult>;
  abstract signIn(email: string, password: string): Promise<AuthSession>;
  /** Google sign-in using an ID token obtained from Android Credential Manager. */
  abstract signInWithGoogleIdToken(idToken: string, nonce: string): Promise<AuthSession>;
  abstract sendPasswordReset(email: string): Promise<void>;
  /** Completes sign-in from an email link opened in the app. Returns null when the link has no code. */
  abstract handleAuthRedirect(url: string): Promise<AuthSession | null>;
  abstract updatePassword(newPassword: string): Promise<void>;
  abstract signOut(): Promise<void>;
  abstract loadProfile(userId: string): Promise<Profile | null>;
  abstract updateProfile(userId: string, patch: Partial<Pick<Profile, 'full_name' | 'avatar_path'>>): Promise<Profile>;
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_credentials' | 'email_not_confirmed' | 'weak_password' | 'email_taken' | 'rate_limited' | 'network' | 'unknown',
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

import type { Command, Person, Snapshot } from '../models/domain';
export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 422,
    public fields: Record<string, string> = {},
    /** Machine-readable BE `errorCode` from ProblemDetails, when provided. */
    public code?: string,
  ) {
    super(message);
  }
}
export interface VisionService {
  readonly mode: 'mock' | 'api';
  session(): Promise<Person | null>;
  login(email: string, password: string): Promise<Person>;
  /** null: the account was created and waits for its email to be verified (BR-70). */
  register(name: string, email: string, password: string): Promise<Person | null>;
  resendVerification(email: string): Promise<string>;
  verifyEmail(email: string, token: string, password: string): Promise<void>;
  setPassword(email: string, token: string, password: string): Promise<void>;
  logout(): Promise<void>;
  logoutAll(): Promise<void>;
  recover(email: string): Promise<string>;
  resetPassword(email: string, code: string, password: string): Promise<void>;
  changePassword(current: string, next: string): Promise<void>;
  profile(values: Pick<Person, 'name' | 'phone' | 'avatar'>): Promise<Person>;
  snapshot(signal?: AbortSignal): Promise<Snapshot>;
  execute(command: Command): Promise<void>;
  resetDemo(): Promise<void>;
  demoAccounts(): Promise<Person[]>;
  addSecondary(viuId: string, email: string): Promise<void>;
  generateLink(viuId: string): Promise<string>;
  acceptLink(code: string): Promise<void>;
  resetAccountPassword(id: string): Promise<string>;
}

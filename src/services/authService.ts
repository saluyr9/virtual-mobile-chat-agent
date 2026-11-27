/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'owner' | 'admin' | 'operator' | 'viewer';

export interface UserProfile {
  id: string;
  email: string;
  role: UserRole;
  created?: number;
}

export interface SetupStatus {
  initialized: boolean;
  userCount: number;
  requiresSetup: boolean;
}

const TOKEN_KEY = 'ai_phone_hub_token';
const USER_KEY = 'ai_phone_hub_user';

type AuthListener = (user: UserProfile | null) => void;

class AuthService {
  private token: string | null = null;
  private currentUser: UserProfile | null = null;
  private listeners: Set<AuthListener> = new Set();
  private initialized: boolean = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.token = localStorage.getItem(TOKEN_KEY);
      const savedUser = localStorage.getItem(USER_KEY);
      if (savedUser) {
        try {
          this.currentUser = JSON.parse(savedUser);
        } catch {}
      }
    }
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    listener(this.currentUser);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((l) => l(this.currentUser));
  }

  public getToken(): string | null {
    return this.token;
  }

  public getCurrentUser(): UserProfile | null {
    return this.currentUser;
  }

  public isAuthenticated(): boolean {
    return !!this.token;
  }

  public getAuthHeaders(): Record<string, string> {
    if (!this.token) return {};
    return {
      Authorization: `Bearer ${this.token}`,
    };
  }

  public async getSetupStatus(): Promise<SetupStatus> {
    const res = await fetch('/api/auth/setup-status');
    if (!res.ok) {
      throw new Error('Failed to retrieve setup status');
    }
    return await res.json();
  }

  public async setupAdmin(email: string, password: string): Promise<{ token: string; user: UserProfile }> {
    const res = await fetch('/api/auth/setup-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to setup administrator');
    }

    this.saveSession(data.token, data.user);
    return data;
  }

  public async login(email: string, password: string): Promise<{ token: string; user: UserProfile }> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Invalid credentials');
    }

    this.saveSession(data.token, data.user);
    return data;
  }

  public async logout(): Promise<void> {
    try {
      if (this.token) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: this.getAuthHeaders(),
        });
      }
    } catch {}
    this.clearSession();
  }

  public async checkMe(): Promise<UserProfile | null> {
    if (!this.token) return null;
    try {
      const res = await fetch('/api/auth/me', {
        headers: this.getAuthHeaders(),
      });
      if (res.status === 401) {
        this.clearSession();
        return null;
      }
      if (!res.ok) return this.currentUser;
      const data = await res.json();
      if (data.user) {
        this.currentUser = data.user;
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));
        this.notify();
        return data.user;
      }
      return null;
    } catch {
      return this.currentUser;
    }
  }

  public async listUsers(): Promise<UserProfile[]> {
    const res = await fetch('/api/auth/users', {
      headers: this.getAuthHeaders(),
    });
    if (!res.ok) throw new Error('Failed to list users');
    return await res.json();
  }

  public async createUser(email: string, password: string, role: UserRole = 'operator'): Promise<any> {
    const res = await fetch('/api/auth/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() },
      body: JSON.stringify({ email, password, role }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create user');
    return data;
  }

  public async updateUserRole(userId: string, role: UserRole): Promise<any> {
    const res = await fetch(`/api/auth/users/${userId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() },
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update user role');
    return data;
  }

  public async deleteUser(userId: string): Promise<any> {
    const res = await fetch(`/api/auth/users/${userId}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders(),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to delete user');
    return data;
  }

  private saveSession(token: string, user: UserProfile) {
    this.token = token;
    this.currentUser = user;
    if (typeof window !== 'undefined') {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    }
    this.notify();
  }

  private clearSession() {
    this.token = null;
    this.currentUser = null;
    if (typeof window !== 'undefined') {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    }
    this.notify();
  }
}

export const authService = new AuthService();

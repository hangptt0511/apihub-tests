import { UserRole } from './types';
import { LoginRequest } from '../models/auth.model';

export function getCredentials(role: UserRole): LoginRequest {
    const prefix = role.toUpperCase();
    const username = process.env[`${prefix}_USERNAME`];
    const password = process.env[`${prefix}_PASSWORD`];
    const clientId = process.env[`${prefix}_CLIENT_ID`];
    const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];

    if (!username || !password || !clientId || !clientSecret) {
        throw new Error(`[Credentials] Missing one of the environment variables for role "${role}"`);
    }
    return { username, password, clientId, clientSecret };
}
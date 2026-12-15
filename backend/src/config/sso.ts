import { ConfidentialClientApplication } from "@azure/msal-node";

/**
 * SSO is on only when all values are set in .env file.
 * Without them the server still starts, and /login and /callback are not mounted.
 */
export function ssoConfigured(): boolean {
    return Boolean(
        process.env.ENTRA_TENANT_ID &&
        process.env.ENTRA_CLIENT_ID &&
        process.env.ENTRA_CLIENT_SECRET &&
        process.env.ENTRA_REDIRECT_URI,
    );
}

let client: ConfidentialClientApplication | null = null;

/** One shared MSAL client, created the first time it is needed. */
export function getMsalClient(): ConfidentialClientApplication {
    if (!client) {
        client = new ConfidentialClientApplication({
            auth: {
                clientId: process.env.ENTRA_CLIENT_ID!,
                authority: `https://login.microsoftonline.com/${process.env.ENTRA_TENANT_ID}`,
                clientSecret: process.env.ENTRA_CLIENT_SECRET!,
            },
        });
    }
    return client;
}
/**
 * The session cookie set by the API: "__Host-bizfinder_session" on https sites (it can only be set by
 * this site itself, over https), "bizfinder_session" on http (local development) and in browsers that
 * signed in before the change.
 */
export const SESSION_COOKIES = ["__Host-bizfinder_session", "bizfinder_session"] as const;

// Mounted login and invitation pages stay within the issuer that started the flow.
export const issuerPath = /^\/user_management\/client_[a-f0-9]{32}(?=\/)/.exec(window.location.pathname)?.[0] ?? "";

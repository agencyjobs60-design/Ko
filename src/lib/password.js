// Shared by the app and the server
export const PW_HINT = "At least 8 characters, with a letter, a number and a special character (e.g. @ # !)";
export const strongPw = (p) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9\s]/.test(p);

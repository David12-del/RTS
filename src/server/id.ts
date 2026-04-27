const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function makeRoomCode(existing: Set<string>) {
  let code = "";
  do {
    code = Array.from({ length: 5 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (existing.has(code));
  return code;
}

export function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

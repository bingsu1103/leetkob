import { URL } from "node:url";

export function parseRun(destination, json) {
  const url = new URL(destination);
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.href !== url.origin + "/"
  )
    throw new Error("Expected an HTTPS origin or local loopback");
  const { labId, students } = JSON.parse(json);
  if (
    typeof labId !== "string" ||
    !/^[\w-]{1,128}$/.test(labId) ||
    !Array.isArray(students) ||
    students.length !== 80
  )
    throw new Error("Expected a lab and 80 students");
  const logins = students.map(({ username, password }) => {
    if (
      typeof username !== "string" ||
      !/^[a-z0-9][a-z0-9._@-]{2,63}$/i.test(username) ||
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128
    )
      throw new Error("Invalid account input");
    return { username: username.toLowerCase(), password };
  });
  if (new Set(logins.map((login) => login.username)).size !== logins.length)
    throw new Error("Duplicate username");
  return { origin: url.origin, labId, students: logins };
}

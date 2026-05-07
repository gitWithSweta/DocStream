import { apiFetch, setStoredAuthToken } from "../api.js";

const styles = `
  :root { font-family: system-ui, sans-serif; }
  body { margin: 0; background: #fafafa; color: #111; }
  .wrap { max-width: 22rem; margin: 3rem auto; padding: 0 1rem; }
  h1 { font-size: 1.35rem; font-weight: 600; margin-bottom: 0.25rem; }
  .sub { color: #666; font-size: 0.9rem; margin-bottom: 1.5rem; }
  .tabs { display: flex; gap: 0; margin-bottom: 1rem; border-bottom: 1px solid #e4e4e7; }
  .tabs button {
    flex: 1; padding: 0.6rem; border: none; background: none; cursor: pointer;
    font-size: 0.95rem; color: #71717a; border-bottom: 2px solid transparent; margin-bottom: -1px;
  }
  .tabs button.active { color: #111; font-weight: 600; border-bottom-color: #2563eb; }
  label { display: block; font-size: 0.8rem; color: #52525b; margin-bottom: 0.25rem; }
  input { width: 100%; box-sizing: border-box; padding: 0.5rem 0.6rem; border: 1px solid #d4d4d8; border-radius: 6px; margin-bottom: 0.75rem; font-size: 1rem; }
  button.submit {
    width: 100%; margin-top: 0.5rem; padding: 0.55rem; font-size: 1rem; font-weight: 500;
    color: #fff; background: #2563eb; border: none; border-radius: 6px; cursor: pointer;
  }
  button.submit:disabled { opacity: 0.6; cursor: not-allowed; }
  .err { color: #b91c1c; font-size: 0.875rem; margin-top: 0.5rem; }
  .back { display: inline-block; margin-top: 1.25rem; font-size: 0.9rem; color: #2563eb; text-decoration: none; }
`;

export function mountLogin(): void {
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app missing");

  const styleEl = document.createElement("style");
  styleEl.textContent = styles;
  document.head.appendChild(styleEl);

  let mode: "signin" | "signup" = "signin";

  function render(): void {
    app.innerHTML = `
      <div class="wrap">
        <h1>Welcome</h1>
        <p class="sub">Sign in or create an account.</p>
        <div class="tabs">
          <button type="button" id="tab-in" class="${mode === "signin" ? "active" : ""}">Sign in</button>
          <button type="button" id="tab-up" class="${mode === "signup" ? "active" : ""}">Sign up</button>
        </div>
        <form id="form">
          ${mode === "signup" ? `<label for="name">Display name</label><input id="name" name="name" autocomplete="name" />` : ""}
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required autocomplete="email" />
          <label for="password">Password</label>
          <input id="password" name="password" type="password" required minlength="8" autocomplete="${mode === "signin" ? "current-password" : "new-password"}" />
          ${mode === "signup" ? `<p style="font-size:0.75rem;color:#71717a;margin:0 0 0.5rem">Use at least 8 characters.</p>` : ""}
          <button type="submit" class="submit" id="submit">${mode === "signin" ? "Sign in" : "Create account"}</button>
          <p class="err" id="err" hidden></p>
        </form>
        <a class="back" href="/">← Home</a>
      </div>
    `;

    document.getElementById("tab-in")?.addEventListener("click", () => {
      mode = "signin";
      render();
    });
    document.getElementById("tab-up")?.addEventListener("click", () => {
      mode = "signup";
      render();
    });

    document.getElementById("form")?.addEventListener("submit", onSubmit);
  }

  async function onSubmit(ev: Event): Promise<void> {
    ev.preventDefault();
    const errEl = document.getElementById("err") as HTMLParagraphElement;
    const submit = document.getElementById("submit") as HTMLButtonElement;
    const email = (document.getElementById("email") as HTMLInputElement).value.trim();
    const password = (document.getElementById("password") as HTMLInputElement).value;
    const nameInput = document.getElementById("name") as HTMLInputElement | null;
    errEl.hidden = true;
    submit.disabled = true;
    try {
      if (mode === "signup") {
        const displayName = nameInput?.value?.trim() ?? "";
        const res = await apiFetch("/v1/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email,
            password,
            displayName: displayName || null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          errEl.textContent = (data as { error?: string }).error ?? res.statusText;
          errEl.hidden = false;
          return;
        }
        const token = (data as { token?: string }).token;
        if (token) setStoredAuthToken(token);
        location.href = "/home";
        return;
      }
      const res = await apiFetch("/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        errEl.textContent = (data as { error?: string }).error ?? "Sign in failed";
        errEl.hidden = false;
        return;
      }
      const token = (data as { token?: string }).token;
      if (token) setStoredAuthToken(token);
      location.href = "/home";
    } finally {
      submit.disabled = false;
    }
  }

  render();
}

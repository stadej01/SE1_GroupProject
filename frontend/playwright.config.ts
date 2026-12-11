import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
const projectSpecs = ["project.spec.ts", "team.spec.ts", "us13.spec.ts", "us19.spec.ts", "tutorial.spec.ts"];

projectSpecs.push("playtest-graph.spec.ts");
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: { viewport: { width: 1440, height: 1000 },
    launchOptions: process.env.CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] }
      : {},
  },
  projects: [
    {
      name: "editor",
      testIgnore: projectSpecs,
      use: { baseURL: "http://127.0.0.1:8765" },
    },
    {
      name: "projects",
      testMatch: projectSpecs,
      use: { baseURL: "http://127.0.0.1:8766" },
    },
  ],
  webServer: [{
    command: "python ../backend/manage.py migrate --noinput && python ../backend/manage.py runserver 127.0.0.1:8765 --noreload",
    url: "http://127.0.0.1:8765",
    reuseExistingServer: false,
    env: { DJANGO_DATABASE_PATH: resolve("../backend/browser-tests.sqlite3"),
      DJANGO_SETTINGS_MODULE: "config.settings_e2e", E2E_EDITOR_DEMO: "1", DJANGO_ALLOWED_HOSTS: "127.0.0.1,localhost" },
  }, {
    command: "python ../backend/manage.py migrate --noinput --settings=config.settings_e2e && python ../backend/manage.py runserver 127.0.0.1:8766 --noreload --settings=config.settings_e2e",
    url: "http://127.0.0.1:8766",
    reuseExistingServer: false,
    env: { DJANGO_DATABASE_PATH: resolve("../backend/project-browser-tests.sqlite3"),
      DJANGO_ALLOWED_HOSTS: "127.0.0.1,localhost" },
  }],
});

projectSpecs.push("password-reset.spec.ts");
process.env.E2E_EMAIL_DIR ??= resolve("test-results", "password-reset-mail");

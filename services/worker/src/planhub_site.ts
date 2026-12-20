import { PlanRoomLoginError, type DownloadedFile, type PlanRoomLogin, type PlanRoomSite } from "@a2z/connectors";

/**
 * PlanHub has no public API, so this drives its website in a headless browser: sign in, open the
 * project from the invitation link, download all files. PlanHub can change its pages at any time;
 * every page detail it depends on is in SELECTORS so a change is a one-place fix.
 * NOTE: these selectors are a first version and must be checked against the live site with a
 * real account before this is switched on for customers.
 */
export const PLANHUB = {
  loginUrl: "https://app.planhub.com/#/login",
  selectors: {
    email: 'input[type="email"], input[name="email"], input[formcontrolname="email"]',
    password: 'input[type="password"]',
    submit: 'button[type="submit"], button:has-text("Log In"), button:has-text("Sign In")',
    loginError: 'text=/invalid|incorrect|not recognized/i',
    signedIn: 'text=/my projects|project search|dashboard/i',
    filesTab: '[role="tab"]:has-text("Files"), [role="tab"]:has-text("Plans"), a:has-text("Files"), a:has-text("Plans")',
    downloadAll: 'button:has-text("Download All"), a:has-text("Download All"), button:has-text("Download all")',
    fileLinks: 'a[href$=".pdf"], a[download]',
  },
  timeoutMs: 60_000,
  downloadTimeoutMs: 10 * 60_000,
};

type Page = {
  goto(url: string, o?: object): Promise<unknown>;
  fill(sel: string, v: string): Promise<void>;
  click(sel: string, o?: object): Promise<void>;
  waitForSelector(sel: string, o?: object): Promise<unknown>;
  locator(sel: string): { count(): Promise<number>; first(): { click(o?: object): Promise<void> }; nth(i: number): { click(o?: object): Promise<void> } };
  waitForEvent(e: "download", o?: object): Promise<{ suggestedFilename(): string; path(): Promise<string | null> }>;
};

export class PlanHubSite implements PlanRoomSite {
  readonly provider = "planhub" as const;
  constructor(private readonly config = PLANHUB) {}

  async fetchFiles(login: PlanRoomLogin, projectUrl: string): Promise<DownloadedFile[]> {
    // Loaded only when a fetch runs; the worker image needs Chromium (npx playwright-core install chromium).
    const { chromium } = (await import("playwright-core")) as { chromium: { launch(o?: object): Promise<{ newContext(o?: object): Promise<{ newPage(): Promise<Page> }>; close(): Promise<void> }> } };
    const { readFile } = await import("node:fs/promises");
    const S = this.config.selectors;
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
      await page.goto(this.config.loginUrl, { timeout: this.config.timeoutMs });
      await page.fill(S.email, login.username);
      await page.fill(S.password, login.password);
      await page.click(S.submit);
      const signedIn = await Promise.race([
        page.waitForSelector(S.signedIn, { timeout: this.config.timeoutMs }).then(() => true),
        page.waitForSelector(S.loginError, { timeout: this.config.timeoutMs }).then(() => false),
      ]);
      if (!signedIn) throw new PlanRoomLoginError("PlanHub didn't accept the user name or password: sign in again in Settings › Connectors");

      await page.goto(projectUrl, { timeout: this.config.timeoutMs });
      if (await page.locator(S.filesTab).count()) await page.locator(S.filesTab).first().click();

      const grab = async (click: () => Promise<void>): Promise<DownloadedFile> => {
        const [dl] = await Promise.all([page.waitForEvent("download", { timeout: this.config.downloadTimeoutMs }), click()]);
        const path = await dl.path();
        if (!path) throw new Error("PlanHub download did not finish");
        return { name: dl.suggestedFilename(), bytes: new Uint8Array(await readFile(path)) };
      };
      if (await page.locator(S.downloadAll).count()) return [await grab(() => page.locator(S.downloadAll).first().click())];
      // no "download all": take the files one by one
      const n = Math.min(await page.locator(S.fileLinks).count(), 300);
      const out: DownloadedFile[] = [];
      for (let i = 0; i < n; i++) out.push(await grab(() => page.locator(S.fileLinks).nth(i).click()));
      if (!out.length) throw new Error("No files found on the PlanHub project page");
      return out;
    } finally {
      await browser.close();
    }
  }
}

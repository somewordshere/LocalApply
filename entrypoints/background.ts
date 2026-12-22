import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { logUrl, recordApplication } from '@/src/core/applications';
import { fillTab, loadKeepFilling, readTabJob, startSteps, stepsHost, stopSteps } from '@/src/core/fill';
import { isEditItem, isSaveItem, menuValue, refreshMenu, watchMenu } from '@/src/core/menu';
import { noteAnswersUsed, saveLearned, type Learned } from '@/src/engine/learn';
import type { Profile } from '@/src/profile/schema';
import { activeProfileName, loadIndex, loadProfile, loadProfileById, saveProfile } from '@/src/profile/store';
import type { Job } from '@/src/engine/job';
import type { Message } from '@/src/core/messages';
import { iconPath, loadPalette, watchPalette, type Palette } from '@/src/ui/palette';

/** How long to wait for the other frames of a tab to report before logging a fill. */
const LOG_AFTER_MS = 1500;
/** After the next step of an application has loaded, how long to let its form appear before filling it. */
const STEP_DELAY_MS = 1000;

const hostOf = (url: string | undefined) => {
  try {
    return new URL(url ?? '').hostname;
  } catch {
    return '';
  }
};

export default defineBackground(() => {
  const sendToTab = (tabId: number, message: Message) => {
    // Rejects on pages without the content script (browser pages, the extension store).
    browser.tabs.sendMessage(tabId, message).catch(() => {});
  };

  // The toolbar button wears the chosen palette's accent. The browser keeps it until it restarts.
  const action = browser.action ?? browser.browserAction;
  const showIcon = (palette: Palette) => {
    const path = Object.fromEntries(([16, 32, 48] as const).map((size) => [size, iconPath(palette, size)]));
    void action.setIcon({ path }).catch(() => {});
  };
  const showSavedIcon = () => void loadPalette().then(showIcon, () => {});
  showSavedIcon();
  browser.runtime.onStartup.addListener(showSavedIcon);
  watchPalette(showIcon);

  // A fresh install starts on the welcome page, which explains LocalApply and leads to the profile.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.tabs.create({ url: browser.runtime.getURL('/welcome.html') });
  });

  // "Fill this field with": built from the active profile, rebuilt when it changes.
  refreshMenu(0);
  watchMenu();
  browser.contextMenus.onClicked.addListener(async (info, tab) => {
    const id = String(info.menuItemId);
    if (isEditItem(id)) return void browser.runtime.openOptionsPage();
    if (tab?.id === undefined) return;
    if (isSaveItem(id)) {
      const save: Message = { type: 'save-field', job: await readTabJob(tab.id) };
      return void browser.tabs.sendMessage(tab.id, save, { frameId: info.frameId ?? 0 }).catch(() => {});
    }
    const value = menuValue(id, await loadProfile());
    if (value === null) return;
    const job = await readTabJob(tab.id);
    const message: Message = { type: 'fill-field', value, job };
    browser.tabs.sendMessage(tab.id, message, { frameId: info.frameId ?? 0 }).catch(() => {});
  });

  // Each of these reads, changes and writes back; two at once (several frames, two tabs) would lose one change.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const done = queue.then(work, work);
    queue = done.catch(() => {});
    return done;
  };
  const changeProfile = (change: (profile: Profile) => Profile) =>
    inTurn(async () => {
      const { active } = await loadIndex();
      await saveProfile(change(await loadProfileById(active)), active);
    });
  /** Answers typed into a form, saved into the active profile. */
  const saveAnswers = (answers: Learned[]) => changeProfile((profile) => saveLearned(profile, answers));
  /** Counts each use of a saved answer, for the list on the profile page. */
  const answersUsed = (ids: string[]) => changeProfile((profile) => noteAnswersUsed(profile, ids));

  // Multi-step applications: once a tab has been filled, each following step on the same site is filled when it
  // loads, until the tab leaves the site or closes. Each page's top frame says which site it is on as it loads
  // (the background can't read tab addresses without the "tabs" permission). Steps that swap the form without
  // loading a page are noticed by the content script itself.
  const stepLoaded = async (tabId: number, host: string) => {
    const filling = await stepsHost(tabId);
    if (!filling) return;
    if (host !== filling) return void stopSteps(tabId);
    if (await loadKeepFilling()) setTimeout(() => void fillTab(tabId, false, true), STEP_DELAY_MS);
  };
  browser.tabs.onRemoved.addListener((tabId) => void stopSteps(tabId));

  browser.commands.onCommand.addListener(async (command) => {
    if (command !== 'fill-form') return;
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) void fillTab(tab.id);
  });

  // Each frame of a tab reports its own result; once they have all come in, a fill that filled something is logged.
  const fills = new Map<number, { filled: number; job: Job; timer: ReturnType<typeof setTimeout> }>();
  const noteFill = (tabId: number, tabUrl: string | undefined, filled: number, job: Job = {}) => {
    const entry = fills.get(tabId);
    if (entry) clearTimeout(entry.timer);
    const merged = {
      filled: (entry?.filled ?? 0) + filled,
      job: {
        company: entry?.job.company || job.company,
        position: entry?.job.position || job.position,
        url: entry?.job.url || job.url,
        description: entry?.job.description || job.description,
      },
    };
    fills.set(tabId, {
      ...merged,
      timer: setTimeout(() => {
        fills.delete(tabId);
        const url = merged.job.url || logUrl(tabUrl ?? '');
        if (merged.filled > 0 && url) {
          void inTurn(async () =>
            recordApplication({
              company: merged.job.company ?? '',
              position: merged.job.position ?? '',
              url,
              profile: await activeProfileName(),
              ...(merged.job.description ? { posting: merged.job.description } : {}),
            }),
          );
        }
      }, LOG_AFTER_MS),
    });
  };

  browser.runtime.onMessage.addListener((message: Message, sender) => {
    if (sender.tab?.id === undefined) return;
    if (message?.type === 'fill-result') {
      const { result } = message;
      // Later steps of an application are part of the one already logged.
      if (!message.auto) noteFill(sender.tab.id, sender.tab.url, result.filled.length, message.job);
      // Steps filled on the way keep it going; a page where nothing was filled doesn't.
      if (message.auto ? result.filled.length > 0 : result.total > 0) {
        const tabId = sender.tab.id;
        const host = hostOf(message.job?.url) || hostOf(sender.tab.url);
        void loadKeepFilling().then((on) => {
          if (on && host) void startSteps(tabId, host);
        });
      }
      if (result.usedAnswers?.length) void answersUsed(result.usedAnswers);
    }
    if (message?.type === 'relay-fill') void fillTab(sender.tab.id);
    if (message?.type === 'page-loaded') void stepLoaded(sender.tab.id, message.host);
    if (message?.type === 'relay-undo') sendToTab(sender.tab.id, { type: 'undo' });
    if (message?.type === 'relay-notice') {
      browser.tabs.sendMessage(sender.tab.id, message.notice, { frameId: 0 }).catch(() => {});
    }
    // Whoever takes a fill back doesn't want the next page filled unasked.
    if (message?.type === 'undo-result') void stopSteps(sender.tab.id);
    // The reply tells the page the answers are saved.
    if (message?.type === 'save-answers') return saveAnswers(message.answers).then(() => true);
  });
});

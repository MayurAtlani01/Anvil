/** Carries the job from the open page into the interview tab. */

export interface JobDraft {
  title: string;
  text: string;
}

const DRAFT_KEY = 'live_interview_job';
const ROOM = 'src/interview/index.html';
const RESUME_KEY = 'anvil_resume_text'; // the prefix keeps it apart per account

export interface SavedResume {
  name: string;
  text: string;
}

/** Runs inside the page: marked text, else the job data most job sites include for search engines, else the page. */
function readJob(): JobDraft {
  const plain = (html: string) =>
    new DOMParser().parseFromString(html.replace(/<(br|\/p|\/li|\/div|\/h\d)[^>]*>/gi, '\n'), 'text/html').body.textContent || '';
  const selected = String(window.getSelection() || '').trim();
  let text = selected.length > 200 ? selected : '';
  for (const script of text ? [] : Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const data = JSON.parse(script.textContent || '');
      const items = Array.isArray(data) ? data : data['@graph'] || [data];
      const job = items.find((item: any) => [item?.['@type']].flat().includes('JobPosting'));
      if (!job?.description) continue;
      const company = typeof job.hiringOrganization === 'string' ? job.hiringOrganization : job.hiringOrganization?.name;
      text = [job.title, company, plain(plain(job.description))].filter(Boolean).join('\n');
      break;
    } catch {
      // Not valid JSON: the visible text is used.
    }
  }
  if (!text) {
    const main = document.querySelector<HTMLElement>('main, [role="main"], article');
    text = main && main.innerText.trim().length > 400 ? main.innerText : document.body.innerText;
  }
  return { title: document.title, text: text.replace(/\n{3,}/g, '\n\n').trim().slice(0, 12000) };
}

/** Opens the interview tab with the job of the page the user is looking at. Works without one too. */
export async function openInterviewForPage(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let draft: JobDraft | undefined;
  if (tab?.id && /^https?:/.test(tab.url || '')) {
    draft = await chrome.scripting
      .executeScript({ target: { tabId: tab.id }, func: readJob })
      .then((results) => results[0]?.result as JobDraft, () => undefined);
  }
  await chrome.storage.session.set({ [DRAFT_KEY]: draft ?? null });
  await chrome.tabs.create({ url: chrome.runtime.getURL(ROOM) });
}

export const openInterviewSession = (id: string) =>
  chrome.tabs.create({ url: `${chrome.runtime.getURL(ROOM)}?session=${encodeURIComponent(id)}` });

export async function takeJobDraft(): Promise<JobDraft | null> {
  return ((await chrome.storage.session.get(DRAFT_KEY))[DRAFT_KEY] as JobDraft) || null;
}

export async function getSavedResume(): Promise<SavedResume | null> {
  return ((await chrome.storage.local.get(RESUME_KEY))[RESUME_KEY] as SavedResume) || null;
}

export async function saveResume(resume: SavedResume | null): Promise<void> {
  if (resume) await chrome.storage.local.set({ [RESUME_KEY]: resume });
  else await chrome.storage.local.remove(RESUME_KEY);
}

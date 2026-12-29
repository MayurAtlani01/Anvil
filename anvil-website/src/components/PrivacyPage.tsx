import React, { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';

interface PrivacyPageProps {
  onNavigate: (path: string) => void;
}

/** Shown as the contact when set. */
const CONTACT_EMAIL = '';

const SECTIONS: { title: string; points: string[] }[] = [
  {
    title: 'Your account',
    points: [
      'We keep your name, email address and ANVIL ID. A password is stored only in hashed form, so we cannot read it.',
      'If you sign in with Google or GitHub, we receive your name, your email address and the ID of that account. We use them only to create and open your ANVIL account. We never see that password, and we cannot open your Gmail, Drive or code.',
    ],
  },
  {
    title: 'Your study data',
    points: [
      'When you are signed in, we store what you save or make: notes, highlights, flashcards, saved pages with their address, progress, interview questions, answers and reports, resume results, and the files and exams in Exam Studio.',
      'The extension works on the pages you visit. When you are signed in, it sends the address of each page you open to our server, to find the highlights you made there. We do not save these addresses in our database, but they can appear in the technical logs of our host.',
      'Text from a page is sent when you use a feature that needs it, such as an AI explanation, or when you save it.',
      'Some data, such as your syllabus and quizzes, stays only in your browser.',
    ],
  },
  {
    title: 'AI and voice',
    points: [
      'AI features send the text, file, resume, job or answer you use them on to Google Gemini. We use its free plan. Google may use that content to improve its products, and people at Google may read it. Do not put secrets in it.',
      'Words you look up go to dictionaryapi.dev and Datamuse. If our own translation is not available, the text goes to MyMemory.',
      'When you turn on the microphone, Chrome sends your voice to Google to turn it into text. We receive the text, not the recording.',
    ],
  },
  {
    title: 'Who else handles data',
    points: [
      'Vercel runs the site, Neon holds the database, Cloudinary stores uploaded files, Upstash counts requests to stop abuse, and Gmail sends our emails. Fonts come from Google Fonts. Each of them receives the technical data it needs, such as your IP address where you connect to it.',
      'We do not sell your data and we show no ads.',
    ],
  },
  {
    title: 'Cookies',
    points: [
      'We use cookies and browser storage only to keep you signed in, protect your account and remember your work. There are no advertising or tracking cookies.',
    ],
  },
  {
    title: 'Deleting your data',
    points: [
      'You can delete saved items in ANVIL yourself. We keep the rest until you ask us to delete your account.',
    ],
  },
];

export const PrivacyPage: React.FC<PrivacyPageProps> = ({ onNavigate }) => {
  useEffect(() => {
    const title = document.title;
    document.title = 'Privacy Policy | ANVIL';
    return () => {
      document.title = title;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#111111] text-[#F5F5F5] selection:bg-[#FF6B5A]/25">
      <main className="max-w-3xl mx-auto px-5 sm:px-8 py-10 sm:py-16">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="inline-flex items-center gap-2 py-2 text-sm font-bold text-[#A7A7A7] hover:text-[#F5F5F5] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> ANVIL
        </a>
        <h1 className="mt-6 text-5xl sm:text-7xl font-black tracking-[-0.05em]">
          Privacy <span className="text-[#FF6B5A]">policy.</span>
        </h1>
        <p className="mt-5 text-[#A7A7A7]">
          For the ANVIL website and Chrome extension. Last updated 29 December 2026.
        </p>

        {SECTIONS.map(({ title, points }) => (
          <section key={title} className="mt-12">
            <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
            {points.map((point) => (
              <p key={point} className="mt-3 leading-relaxed text-[#C9C9C9]">
                {point}
              </p>
            ))}
          </section>
        ))}

        <section className="mt-12">
          <h2 className="text-2xl font-extrabold tracking-tight">Contact</h2>
          <p className="mt-3 leading-relaxed text-[#C9C9C9]">
            To delete your account or ask about your data,{' '}
            {CONTACT_EMAIL ? (
              <>
                write to{' '}
                <a href={`mailto:${CONTACT_EMAIL}`} className="font-bold text-[#FF6B5A] hover:underline">
                  {CONTACT_EMAIL}
                </a>
                .
              </>
            ) : (
              'reply to any email ANVIL has sent you.'
            )}
          </p>
        </section>
      </main>
    </div>
  );
};

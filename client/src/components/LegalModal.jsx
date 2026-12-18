import React from 'react';
import { CosmicModal, MagneticButton } from './MotionPrimitives';

export default function LegalModal({ open, tab = 'privacy', reducedMotion, onSelectTab, onClose }) {
  return (
    <CosmicModal open={open} onClose={onClose} id="legalModal" title="Privacy, Terms, and Disclosures" maxWidth="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-lg font-bold text-white m-0">Legal, Privacy &amp; Trust Center</h3>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'privacy', label: 'Privacy Policy' },
            { id: 'terms', label: 'Terms of Service' },
            { id: 'retention', label: 'Data & DMCA' },
          ].map((t) => (
            <MagneticButton
              key={t.id}
              active={tab === t.id}
              reducedMotion={reducedMotion}
              onClick={() => onSelectTab(t.id)}
              className="!px-2.5 !py-1 !text-xs"
            >
              {t.label}
            </MagneticButton>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-white/12 bg-indigo-950/25 backdrop-blur-md p-4 text-xs sm:text-sm text-slate-200 leading-relaxed space-y-3 max-h-[58vh] overflow-y-auto">
        {tab === 'privacy' && (
          <>
            <p className="text-slate-300"><strong>Effective Date:</strong> 2026-12-18 (Version 2026-12-18)</p>
            <p><strong>1. Data We Collect:</strong> Only what is needed to operate multi-angle replay rooms: uploaded video clips, room metadata (angle names, alignment offsets, spatial coordinates), optional chat messages, and—if you register an account—your email address, display name, hashed password, and recorded Terms acceptance.</p>
            <p><strong>2. Zero Unauthorized AI Training &amp; Zero Ad Trackers:</strong> AngleRoom does <strong>not</strong> sell your videos, does <strong>not</strong> run third-party advertising trackers, and does <strong>not</strong> use your uploaded clips to train AI models.</p>
            <p><strong>3. Essential Cookies &amp; Diagnostics:</strong> Strictly necessary cookies (<code>angleroom_sid</code>, <code>angleroom_csrf</code>) protect login sessions and prevent CSRF attacks. Local speed diagnostics remain blocked unless you explicitly choose <em>Accept Diagnostics</em>.</p>
            <p><strong>4. Your Rights (Access, Portability &amp; Deletion):</strong> Signed-in users can export all account &amp; room JSON data or permanently delete their account and associated clips at any time via the <strong>Account &amp; Privacy</strong> panel.</p>
            <p><strong>5. Children&apos;s Privacy:</strong> Accounts require age confirmation (13+) or verified parental/guardian consent.</p>
          </>
        )}

        {tab === 'terms' && (
          <>
            <p className="text-slate-300"><strong>Terms Version:</strong> 2026-12-18</p>
            <p><strong>1. Acceptable Use:</strong> You represent that you own or have permission from participants to upload event clips into a room. Do not upload unlawful, abusive, or infringing content.</p>
            <p><strong>2. Pricing, Refunds &amp; Cancellation:</strong> AngleRoom is currently free local software with zero hidden fees, no subscriptions, and no auto-renewals. If paid plans are introduced later, clear cancellation and refund terms will be posted before any charge.</p>
            <p><strong>3. Service Availability:</strong> Provided on an as-is, best-effort basis without synthetic SLA guarantees.</p>
            <p><strong>4. AI Content Labeling:</strong> Any future AI-generated highlight or analysis output will be clearly labeled as AI-assisted.</p>
          </>
        )}

        {tab === 'retention' && (
          <>
            <p><strong>1. Data Retention Limits:</strong> Inactive rooms and uploaded clips expire automatically after <strong>24 hours</strong> (configurable via <code>ROOM_RETENTION_HOURS</code>) and are purged by a background cleanup job.</p>
            <p><strong>2. Sub-Processors:</strong> AngleRoom runs locally on your Node.js host with filesystem storage (<code>uploads/</code>, <code>data/</code>) and uses zero third-party analytics or external cloud sub-processors in local mode.</p>
            <p><strong>3. DMCA &amp; Business Contact:</strong> For copyright takedowns, privacy inquiries, or data deletion requests, contact <code>privacy@angleroom.local</code> / <code>dmca@angleroom.local</code>.</p>
            <p><strong>4. Open-Source Licenses:</strong> Built with Express, Socket.io, Multer, Helmet, React, Three.js, React Three Fiber, Drei, Framer Motion, GSAP, and Tailwind CSS under their respective MIT/Apache/ISC licenses.</p>
          </>
        )}
      </div>

      <div className="flex justify-end mt-4">
        <MagneticButton variant="primary" reducedMotion={reducedMotion} onClick={onClose}>
          Close
        </MagneticButton>
      </div>
    </CosmicModal>
  );
}

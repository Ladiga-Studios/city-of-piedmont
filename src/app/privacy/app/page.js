import '../../pages.css';
import Link from 'next/link';
import { SITE } from '@/lib/site';
import { pageMeta } from '@/lib/seo';

// Kept out of search results until the app launches (Nate, Nov 29, 2026): the
// store reviewers need this URL, but the pickup service isn't announced yet.
// At launch: delete `robots` here and put /privacy/app back in sitemap.js.
export const metadata = {
  ...pageMeta({
    title: 'City of Piedmont App Privacy Policy',
    description:
      'What the City of Piedmont app for iPhone, iPad and Android collects, why, who can see it, and how to have it removed.',
    path: '/privacy/app',
  }),
  robots: { index: false, follow: false },
};

const UPDATED = 'November 28, 2026';

export default function AppPrivacyPolicy() {
  return (
    <>
      <section className="page-hero">
        <div className="container inner">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/">Home</Link><span aria-hidden="true">/</span>
            <Link href="/privacy">Privacy Policy</Link><span aria-hidden="true">/</span>
            <span>App</span>
          </nav>
          <p className="eyebrow">Legal</p>
          <h1>City of Piedmont App Privacy Policy</h1>
          <p>What the City&rsquo;s app collects and how it is used.</p>
        </div>
      </section>

      <section className="section">
        <div className="container prose">
          <p className="legal-updated">Last updated: {UPDATED}</p>
          <p>
            This policy covers the &ldquo;City of Piedmont&rdquo; app for iPhone, iPad and
            Android. The app is the City of Piedmont, Alabama&rsquo;s official app. Ladiga
            Studios LLC builds and runs it for the City and publishes it in the App Store
            and Google Play. The <Link href="/privacy">website privacy policy</Link> covers
            piedmontcity.org.
          </p>

          <h2>Using the app without an account</h2>
          <p>
            News, events, departments, Council, minutes, notices, parks and the business
            directory need no account and collect nothing about you. The app has no ads,
            no analytics and no tracking, and it does not sell or share your information
            with advertisers or data brokers.
          </p>

          <h2>Pickup requests</h2>
          <p>When you request a junk or limb pickup, the app sends the City:</p>
          <ul>
            <li><strong>Street address</strong>, and the map location of that address.</li>
            <li><strong>Your name and phone number</strong>, so the crew can reach you if they can&rsquo;t find the pile.</li>
            <li><strong>Notes and a photo</strong>, only if you add them.</li>
          </ul>
          <p>
            If you tap &ldquo;Use my location,&rdquo; the app reads your location once, while
            the app is open, to fill in the address. It never tracks your location in the
            background. City staff use the request to schedule and record the pickup.
          </p>

          <h2>City employees</h2>
          <p>
            Staff sign in with a work account the City creates. For staff, the app also
            records the location of piles they mark from the truck, which stops are
            picked up and by whom, and a device token so the app can send work
            notifications. The truck map shows where staff are only while they have the
            app open on a route.
          </p>

          <h2>Who can see it</h2>
          <p>
            Requests are visible only to signed-in City staff who handle pickups. Pickup
            reports shared by staff leave out names and phone numbers unless a staff
            member chooses to include them. The information is stored with our service
            providers (Supabase for the database, Google Maps for maps and directions,
            Resend for the daily email to the crew), only to run the app.
          </p>

          <h2>How long it is kept</h2>
          <p>
            Pickup requests are kept as City records. As a unit of Alabama local
            government, records may be subject to the Alabama Open Records Act and the
            City&rsquo;s records-retention schedule.
          </p>

          <h2>Your choices</h2>
          <ul>
            <li>Location, camera and photo access are optional; you can type the address and skip the photo.</li>
            <li>You can turn off notifications or location access at any time in your phone&rsquo;s settings.</li>
            <li>To see, correct or remove a request, or a staff account, contact City Hall below.</li>
          </ul>

          <h2>Children</h2>
          <p>The app is for a general audience and is not directed to children under 13. We do not knowingly collect information from children.</p>

          <h2>Contact</h2>
          <p>
            City of Piedmont, {SITE.address}, {SITE.cityState}.{' '}
            <a href={`mailto:${SITE.email}`}>{SITE.email}</a> or{' '}
            <a href={SITE.phoneHref}>{SITE.phone}</a>.
          </p>
        </div>
      </section>
    </>
  );
}

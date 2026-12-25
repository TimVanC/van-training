import { Link } from 'react-router-dom';

/** Public pages: reachable signed out, linked from login and the text opt-in. */

const OPERATOR = 'Vanhaus';
const CONTACT_EMAIL = 'timvancau@gmail.com';
const UPDATED = 'December 25, 2026';

function LegalPage({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="page legal-page">
      <article className="legal-card">
        <h1>{title}</h1>
        <p className="legal-updated">
          Van Training is operated by {OPERATOR}. Last updated {UPDATED}.
        </p>
        {children}
        <h2>Contact</h2>
        <p>
          Questions about this page: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
        <p className="legal-links">
          <Link to="/">Van Training</Link> · <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy Policy</Link>
        </p>
      </article>
    </div>
  );
}

export function Terms(): React.JSX.Element {
  return (
    <LegalPage title="Terms and Conditions">
      <h2>The service</h2>
      <p>
        Van Training is a personal fitness tracking app for logging workouts and following training, hydration and
        nutrition targets. By creating an account or using the app you agree to these terms.
      </p>

      <h2>Your account</h2>
      <p>
        You are responsible for keeping your login details private and for what happens under your account. You can
        export or delete your account and its data at any time from Settings.
      </p>

      <h2>Not medical advice</h2>
      <p>
        Training, hydration, calorie and macronutrient numbers in the app and in its messages are general estimates,
        not medical or dietary advice. Talk to a qualified professional before changing your training or diet,
        especially if you have a health condition.
      </p>

      <h2 id="sms">Text message reminders</h2>
      <p>
        <strong>Program:</strong> Van Training Reminders. If you opt in, we text you your daily water, calorie and
        macronutrient targets and progress check-ins through the day.
      </p>
      <p>
        <strong>How to opt in:</strong> sign in, open Settings, enter your mobile number under Text reminders and tick
        the consent box. Opting in is optional and is not a condition of using the app.
      </p>
      <p>
        <strong>Message frequency:</strong> recurring, up to 4 messages per day.
      </p>
      <p>
        <strong>Cost:</strong> we do not charge for texts. Message and data rates from your mobile carrier may apply.
      </p>
      <p>
        <strong>How to opt out:</strong> reply STOP to any message, or turn off Text reminders in Settings. You will
        get one confirmation text and no further messages unless you opt in again.
      </p>
      <p>
        <strong>Help:</strong> reply HELP to any message, or email{' '}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
      <p>
        Carriers are not liable for delayed or undelivered messages. How we handle your phone number is described in
        the <Link to="/privacy">Privacy Policy</Link>.
      </p>

      <h2>Availability</h2>
      <p>
        The app is provided as is, without warranties. We may change or discontinue features, and we are not liable
        for losses arising from use of the app, to the extent the law allows.
      </p>

      <h2>Changes</h2>
      <p>If these terms change, the updated version will be posted on this page with a new date.</p>
    </LegalPage>
  );
}

export function Privacy(): React.JSX.Element {
  return (
    <LegalPage title="Privacy Policy">
      <h2>What we collect</h2>
      <p>
        Your email address and login, the workouts, sets, notes and check-ins you log, your reminder settings, and, if
        you opt in to text reminders, your mobile number and the time you gave consent.
      </p>

      <h2>How we use it</h2>
      <p>
        To run the app: show your training history and progress, generate coaching responses, and send the
        notifications and text reminders you turned on. We do not sell your data or use it for advertising.
      </p>

      <h2 id="sms">Mobile numbers and text messaging</h2>
      <p>
        Your mobile number is used only to send the text reminders you opted in to. We do not sell, rent or share
        mobile numbers or text messaging consent with third parties or affiliates for marketing or promotional
        purposes. Your number is passed to our messaging provider solely so it can deliver those messages.
      </p>

      <h2>Apps you connect</h2>
      <p>
        Only if you allow it, the KENSO app can read your split (its days, exercises, sets and rep ranges), and for each
        workout you log when it was, which day it was, the exercises, the number of sets, and how close to failure you trained. It cannot
        change anything, and it does not get your password, notes or weights. You can disconnect it in Settings at any
        time. What KENSO already received is covered by its own privacy policy.
      </p>

      <h2>Service providers</h2>
      <p>
        We use hosting, database, messaging and AI providers to operate the app. They process data on our behalf, only
        to provide their service to us.
      </p>

      <h2>Your choices</h2>
      <p>
        You can export all of your data or delete your account from Settings; deleting your account removes your data,
        including any saved mobile number. You can stop text reminders at any time by replying STOP or turning them
        off in Settings.
      </p>

      <h2>Changes</h2>
      <p>If this policy changes, the updated version will be posted on this page with a new date.</p>
    </LegalPage>
  );
}

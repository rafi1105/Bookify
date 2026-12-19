import { Armchair, Bus, TicketCheck, WalletCards } from 'lucide-react';

const POINTS = [
  { icon: Armchair, text: 'Choose your own seat on the seat map' },
  { icon: WalletCards, text: 'Pay once and keep every receipt' },
  { icon: TicketCheck, text: 'Find, change or cancel any booking' },
];

export default function AuthCard({ title, subtitle, children, footer }) {
  return (
    <div className="auth-wrap">
      <div className="auth-shell">
        <aside className="auth-aside" aria-hidden="true">
          <span className="auth-aside-mark"><Bus size={22} /></span>
          <p className="auth-aside-title">Every seat, every route, one account.</p>
          <ul className="auth-points">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text}><Icon size={18} />{text}</li>
            ))}
          </ul>
          <span className="auth-road" />
        </aside>
        <div className="auth-panel stack">
          <div className="stack-s">
            <h1>{title}</h1>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          {children}
          {footer && <div className="auth-footer small muted">{footer}</div>}
        </div>
      </div>
    </div>
  );
}

// Landing page without login credentials: choose Admin, Supervisor, or Planner directly.
import { api } from './api.js';
import { h, put, setStatus, demandBars } from './ui.js';

const ROLES = [
  {
    role: 'admin',
    title: 'Admin',
    description: 'Review submitted plans, run Prediction Studio, inspect Insights, and manage users.',
  },
  {
    role: 'supervisor',
    title: 'Supervisor',
    description: 'Carry out approved plans, follow street checklists, and book low-hour jobs.',
  },
  {
    role: 'planner',
    title: 'Planner',
    description: 'Forecast hourly bike demand and draft or submit capacity plans.',
  },
];

export function renderLogin(root, onSignedIn) {
  const status = h('p', { class: 'status-line', role: 'alert' });
  const buttons = [];

  async function enterRole(role, title) {
    buttons.forEach((b) => { b.disabled = true; });
    setStatus(status, `Opening ${title}…`);
    try {
      const { user } = await api('/auth/enter', { method: 'POST', body: { role } });
      onSignedIn(user);
    } catch (error) {
      setStatus(status, error.message, true);
      buttons.forEach((b) => { b.disabled = false; });
    }
  }

  for (const item of ROLES) {
    const button = h('button', {
      type: 'button',
      class: 'role-option',
      onClick: () => enterRole(item.role, item.title),
    },
    h('span', { class: 'role-option-head' },
      h('span', { class: `role-chip role-${item.role}` }, item.title),
      h('span', { class: 'role-option-arrow', 'aria-hidden': 'true' }, '→')),
    h('span', { class: 'role-option-desc' }, item.description));
    buttons.push(button);
  }

  put(root, h('section', { class: 'login' },
    h('div', { class: 'login-art' },
      h('h1', {}, 'City-Wide Bicycle Demand Forecasting & Capacity Allocation'),
      demandBars('login-bars')),
    h('div', { class: 'login-side' },
      h('div', { class: 'login-card role-picker' },
        h('h2', { class: 'role-picker-title' }, 'Select a workspace'),
        h('p', { class: 'role-picker-sub' }, 'Choose a role to open the application without login credentials.'),
        h('div', { class: 'role-options' }, buttons),
        status))));
}

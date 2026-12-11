/*
 * Masks personal data for the public, read-only demo admin, so visitors exploring
 * the admin panel never see real customers' emails, phone numbers or addresses.
 */

export function maskEmail(email = '') {
  const [local, domain = ''] = email.split('@');
  const [host, ...tld] = domain.split('.');
  const keep = (s, n) => (s.length <= n ? `${s[0] ?? ''}***` : `${s.slice(0, n)}***`);
  return `${keep(local, 2)}@${keep(host || '', 1)}${tld.length ? `.${tld.join('.')}` : ''}`;
}

export function maskName(name = '') {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first;
}

const maskPhone = (phone = '') => phone.replace(/\d(?=\d{2})/g, '•');

export function maskUser(user) {
  if (!user || user.isDemo) return user; // demo accounts are not personal data
  return { ...user, name: maskName(user.name), email: maskEmail(user.email) };
}

export function maskOrder(order) {
  const a = order.shippingAddress ?? {};
  return {
    ...order,
    user: order.user && typeof order.user === 'object' ? maskUser(order.user) : order.user,
    shippingAddress: {
      ...a,
      fullName: maskName(a.fullName),
      address: '••• (hidden in demo)',
      postalCode: a.postalCode ? `${String(a.postalCode).slice(0, 2)}•••` : a.postalCode,
      phone: maskPhone(a.phone),
    },
  };
}

/** True when the request comes from the public read-only demo admin. */
export const isDemoAdmin = (req) => req.user?.role === 'admin' && req.user?.isDemo === true;

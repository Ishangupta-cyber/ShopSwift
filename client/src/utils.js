const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

export const formatPrice = (n) => inr.format(n ?? 0);

export const formatDate = (d) =>
  new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export const CATEGORIES = ['electronics', 'fashion', 'home', 'books', 'sports', 'beauty'];

export const PLACEHOLDER_IMG = 'https://placehold.co/600x600?text=No+Image';

import { Link } from 'react-router-dom';
export default function NotFound() {
  return <div className="container-custom flex flex-col items-center justify-center min-h-[60vh] px-4 text-center">
    <p className="store-eyebrow">404 · Page not found</p><h1>We couldn’t find this page.</h1>
    <p className="mt-4 mb-6 max-w-md">The link may have changed. Browse the collection or return to the homepage.</p>
    <div className="flex flex-wrap justify-center gap-3"><Link to="/shop" className="store-button">Browse artwork</Link><Link to="/" className="store-button store-button-outline">Back to homepage</Link></div>
  </div>;
}

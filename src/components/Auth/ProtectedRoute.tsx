import { type ReactNode, Suspense } from 'react';
import { Navigate, useLocation } from 'react-router';
import { LoadingSpinner } from '@/components/Layout/LoadingSpinner';
import { useAuth } from '@/contexts/AuthContext';

export const ProtectedRoute = ({ children }: { children: ReactNode }) => {
  const { session, isLoading } = useAuth();
  const location = useLocation();
  // The same spinner covers a lazy page's chunk download, so the hand-off doesn't flash.
  const spinner = <LoadingSpinner fullScreen message="Loading your adventure..." size="lg" variant="adventure" />;
  if (isLoading) {
    return spinner;
  }
  if (!session) {
    return <Navigate replace state={{ from: location.pathname + location.hash }} to="/login" />;
  }
  return <Suspense fallback={spinner}>{children}</Suspense>;
};

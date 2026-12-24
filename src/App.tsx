import { Analytics } from '@vercel/analytics/react';
import { lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { ProtectedRoute } from '@/components/Auth/ProtectedRoute';
import { ToastProvider } from '@/components/Layout/Toast';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { HomeRedirect } from '@/pages/HomeRedirect';
import { LoginPage } from '@/pages/LoginPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';

// The map, drag-and-drop and import code ship in their own chunks, so the first paint doesn't wait on them.
const loadTripPage = () => import('@/pages/TripPage');
const loadTripLibraryPage = () => import('@/pages/TripLibraryPage');
const loadNewTripPage = () => import('@/pages/NewTripPage');
const TripPage = lazy(() => loadTripPage().then((m) => ({ default: m.TripPage })));
const TripLibraryPage = lazy(() => loadTripLibraryPage().then((m) => ({ default: m.TripLibraryPage })));
const NewTripPage = lazy(() => loadNewTripPage().then((m) => ({ default: m.NewTripPage })));
// Fetched at boot, not on first visit: the chunks download while auth restores, a page opened
// later still works offline, and a deploy mid-session can't leave a route pointing at a gone chunk.
loadTripPage();
loadTripLibraryPage();
loadNewTripPage();

const App = () => (
  <>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ToastProvider>
        <Routes>
          <Route element={<LoginPage />} path="/login" />
          <Route element={<ForgotPasswordPage />} path="/forgot-password" />
          <Route element={<ResetPasswordPage />} path="/reset-password" />
          <Route
            element={
              <ProtectedRoute>
                <HomeRedirect />
              </ProtectedRoute>
            }
            path="/"
          />
          <Route
            element={
              <ProtectedRoute>
                <TripLibraryPage />
              </ProtectedRoute>
            }
            path="/trips"
          />
          <Route
            element={
              <ProtectedRoute>
                <NewTripPage />
              </ProtectedRoute>
            }
            path="/trips/new"
          />
          <Route
            element={
              <ProtectedRoute>
                <TripPage />
              </ProtectedRoute>
            }
            path="/trips/:tripId/journal?"
          />
          <Route
            element={
              <ProtectedRoute>
                <HomeRedirect />
              </ProtectedRoute>
            }
            path="*"
          />
        </Routes>
      </ToastProvider>
    </BrowserRouter>
    <Analytics />
  </>
);

export default App;

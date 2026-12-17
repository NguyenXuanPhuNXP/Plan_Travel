import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { TripProvider } from './context/TripContext';
import { NotificationProvider } from './context/NotificationContext';
import { PreferencesProvider } from './context/PreferencesContext';
import './index.css';
import './dropdowns.css';
import App from './App.jsx';


createRoot(document.getElementById('root')).render(
  <StrictMode>
    <PreferencesProvider>
      <BrowserRouter>
        <AuthProvider>
          <TripProvider>
            <NotificationProvider>
              <App />
            </NotificationProvider>
          </TripProvider>
        </AuthProvider>
      </BrowserRouter>
    </PreferencesProvider>
  </StrictMode>,
);

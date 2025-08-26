import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import { Toaster } from 'react-hot-toast';
import { HelmetProvider } from 'react-helmet-async';

// Store
import { store, persistor } from './store/store';

// Components
import Layout from './components/Layout/Layout';
import ProtectedRoute from './components/Auth/ProtectedRoute';
import LoadingSpinner from './components/Common/LoadingSpinner';
import ErrorBoundary from './components/Common/ErrorBoundary';
import EncryptionProvider from './components/Encryption/EncryptionProvider';

// Pages
import Login from './pages/Auth/Login';
import Register from './pages/Auth/Register';
import ForgotPassword from './pages/Auth/ForgotPassword';
import ResetPassword from './pages/Auth/ResetPassword';
import TwoFactorSetup from './pages/Auth/TwoFactorSetup';
import TwoFactorVerify from './pages/Auth/TwoFactorVerify';

// Main Pages
import Dashboard from './pages/Dashboard/Dashboard';
import FileManager from './pages/Files/FileManager';
import FileUpload from './pages/Files/FileUpload';
import FileDetail from './pages/Files/FileDetail';
import SharedFiles from './pages/Files/SharedFiles';
import ShareManager from './pages/Shares/ShareManager';
import ShareDetail from './pages/Shares/ShareDetail';
import PublicShare from './pages/Shares/PublicShare';
import Analytics from './pages/Analytics/Analytics';
import UserProfile from './pages/Profile/UserProfile';
import Settings from './pages/Settings/Settings';
import SecuritySettings from './pages/Settings/SecuritySettings';

// Admin Pages
import AdminDashboard from './pages/Admin/AdminDashboard';
import UserManagement from './pages/Admin/UserManagement';
import SystemSettings from './pages/Admin/SystemSettings';
import AuditLogs from './pages/Admin/AuditLogs';

// Common Pages
import NotFound from './pages/Common/NotFound';
import Unauthorized from './pages/Common/Unauthorized';
import Maintenance from './pages/Common/Maintenance';

// Hooks
import { useAppSelector, useAppDispatch } from './hooks/redux';
import { initializeEncryption } from './store/slices/encryptionSlice';

// Services
import { encryptionService } from './services/encryptionService';
import { socketService } from './services/socketService';

// Theme configuration with security-focused design
const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#1976d2',
      light: '#42a5f5',
      dark: '#1565c0',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#dc004e',
      light: '#ff5983',
      dark: '#9a0036',
      contrastText: '#ffffff',
    },
    background: {
      default: '#f5f5f5',
      paper: '#ffffff',
    },
    success: {
      main: '#2e7d32',
      light: '#4caf50',
      dark: '#1b5e20',
    },
    warning: {
      main: '#ed6c02',
      light: '#ff9800',
      dark: '#e65100',
    },
    error: {
      main: '#d32f2f',
      light: '#f44336',
      dark: '#c62828',
    },
    info: {
      main: '#0288d1',
      light: '#03a9f4',
      dark: '#01579b',
    },
  },
  typography: {
    fontFamily: '"Roboto", "Helvetica", "Arial", sans-serif',
    h1: {
      fontSize: '2.5rem',
      fontWeight: 500,
      lineHeight: 1.2,
    },
    h2: {
      fontSize: '2rem',
      fontWeight: 500,
      lineHeight: 1.3,
    },
    h3: {
      fontSize: '1.75rem',
      fontWeight: 500,
      lineHeight: 1.4,
    },
    h4: {
      fontSize: '1.5rem',
      fontWeight: 500,
      lineHeight: 1.4,
    },
    h5: {
      fontSize: '1.25rem',
      fontWeight: 500,
      lineHeight: 1.5,
    },
    h6: {
      fontSize: '1rem',
      fontWeight: 500,
      lineHeight: 1.6,
    },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          borderRadius: 8,
          fontWeight: 500,
          boxShadow: 'none',
          '&:hover': {
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          },
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
          border: '1px solid rgba(0,0,0,0.05)',
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          borderRadius: 8,
        },
      },
    },
    MuiTextField: {
      styleOverrides: {
        root: {
          '& .MuiOutlinedInput-root': {
            borderRadius: 8,
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 16,
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 8,
        },
      },
    },
  },
});

// Role-based route component
const RoleBasedRoute: React.FC<{ 
  children: React.ReactNode;
  requiredRole?: string;
  requiredPermission?: string;
}> = ({ children, requiredRole, requiredPermission }) => {
  const { user } = useAppSelector((state) => state.auth);
  
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  
  if (requiredRole && user.role !== requiredRole) {
    return <Navigate to="/unauthorized" replace />;
  }
  
  if (requiredPermission && !user.permissions?.includes(requiredPermission)) {
    return <Navigate to="/unauthorized" replace />;
  }
  
  return <>{children}</>;
};

// App initialization component
const AppInitializer: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const dispatch = useAppDispatch();
  const { isAuthenticated, user } = useAppSelector((state) => state.auth);
  const { isInitialized } = useAppSelector((state) => state.encryption);

  useEffect(() => {
    // Initialize encryption service
    const initEncryption = async () => {
      try {
        await encryptionService.initialize();
        dispatch(initializeEncryption());
      } catch (error) {
        console.error('Failed to initialize encryption:', error);
      }
    };

    initEncryption();
  }, [dispatch]);

  useEffect(() => {
    // Initialize socket connection when authenticated
    if (isAuthenticated && user) {
      socketService.connect(user.id);
    } else {
      socketService.disconnect();
    }

    return () => {
      socketService.disconnect();
    };
  }, [isAuthenticated, user]);

  if (!isInitialized) {
    return <LoadingSpinner message="Initializing security features..." />;
  }

  return <>{children}</>;
};

function App() {
  return (
    <ErrorBoundary>
      <HelmetProvider>
        <Provider store={store}>
          <PersistGate loading={<LoadingSpinner />} persistor={persistor}>
            <ThemeProvider theme={theme}>
              <CssBaseline />
              <EncryptionProvider>
                <AppInitializer>
                  <Router>
                    <div className="App">
                      <Routes>
                        {/* Public Routes */}
                        <Route path="/login" element={<Login />} />
                        <Route path="/register" element={<Register />} />
                        <Route path="/forgot-password" element={<ForgotPassword />} />
                        <Route path="/reset-password/:token" element={<ResetPassword />} />
                        <Route path="/2fa/setup" element={<TwoFactorSetup />} />
                        <Route path="/2fa/verify" element={<TwoFactorVerify />} />
                        
                        {/* Public Share Access */}
                        <Route path="/share/:token" element={<PublicShare />} />
                        
                        {/* Maintenance Mode */}
                        <Route path="/maintenance" element={<Maintenance />} />
                        
                        {/* Protected Routes */}
                        <Route path="/" element={
                          <ProtectedRoute>
                            <Layout />
                          </ProtectedRoute>
                        }>
                          {/* Default redirect */}
                          <Route index element={<Navigate to="/dashboard" replace />} />
                          
                          {/* Main Application Routes */}
                          <Route path="dashboard" element={<Dashboard />} />
                          
                          {/* File Management */}
                          <Route path="files" element={<FileManager />} />
                          <Route path="files/upload" element={<FileUpload />} />
                          <Route path="files/:id" element={<FileDetail />} />
                          <Route path="files/shared" element={<SharedFiles />} />
                          
                          {/* Share Management */}
                          <Route path="shares" element={<ShareManager />} />
                          <Route path="shares/:id" element={<ShareDetail />} />
                          
                          {/* Analytics */}
                          <Route path="analytics" element={<Analytics />} />
                          
                          {/* User Profile & Settings */}
                          <Route path="profile" element={<UserProfile />} />
                          <Route path="settings" element={<Settings />} />
                          <Route path="settings/security" element={<SecuritySettings />} />
                          
                          {/* Admin Routes */}
                          <Route path="admin" element={
                            <RoleBasedRoute requiredRole="ADMIN">
                              <AdminDashboard />
                            </RoleBasedRoute>
                          } />
                          <Route path="admin/users" element={
                            <RoleBasedRoute requiredRole="ADMIN">
                              <UserManagement />
                            </RoleBasedRoute>
                          } />
                          <Route path="admin/settings" element={
                            <RoleBasedRoute requiredRole="ADMIN">
                              <SystemSettings />
                            </RoleBasedRoute>
                          } />
                          <Route path="admin/audit" element={
                            <RoleBasedRoute requiredRole="ADMIN">
                              <AuditLogs />
                            </RoleBasedRoute>
                          } />
                          
                          {/* Error Pages */}
                          <Route path="unauthorized" element={<Unauthorized />} />
                          <Route path="*" element={<NotFound />} />
                        </Route>
                        
                        {/* Catch all */}
                        <Route path="*" element={<Navigate to="/login" replace />} />
                      </Routes>
                      
                      {/* Toast Notifications */}
                      <Toaster
                        position="top-right"
                        toastOptions={{
                          duration: 4000,
                          style: {
                            background: '#363636',
                            color: '#fff',
                            borderRadius: '8px',
                            fontSize: '14px',
                            maxWidth: '500px',
                          },
                          success: {
                            duration: 3000,
                            iconTheme: {
                              primary: '#4caf50',
                              secondary: '#fff',
                            },
                          },
                          error: {
                            duration: 6000,
                            iconTheme: {
                              primary: '#f44336',
                              secondary: '#fff',
                            },
                          },
                          loading: {
                            iconTheme: {
                              primary: '#1976d2',
                              secondary: '#fff',
                            },
                          },
                        }}
                      />
                    </div>
                  </Router>
                </AppInitializer>
              </EncryptionProvider>
            </ThemeProvider>
          </PersistGate>
        </Provider>
      </HelmetProvider>
    </ErrorBoundary>
  );
}

export default App;

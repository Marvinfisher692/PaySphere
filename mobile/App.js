/**
 * Mobile App Entry Point
 * React Native mobile application with navigation and theme management
 */

import React, { useState, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Provider as PaperProvider } from 'react-native-paper';
import { 
  SafeAreaProvider, 
  SafeAreaView,
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Platform
} from 'react-native';
import { 
  HomeIcon,
  WalletIcon,
  UserGroupIcon,
  UserIcon,
  Cog6ToothIcon
} from 'react-native-heroicons/outline';
import { 
  HomeIcon as HomeSolid,
  WalletIcon as WalletSolid,
  UserGroupIcon as UserGroupSolid,
  UserIcon as UserSolid
} from 'react-native-heroicons/solid';

// Import screens
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import WalletScreen from './src/screens/WalletScreen';
import GroupsScreen from './src/screens/GroupsScreen';
import GroupDetailsScreen from './src/screens/GroupDetailsScreen';
import CreateGroupScreen from './src/screens/CreateGroupScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import SettingsScreen from './src/screens/SettingsScreen';

// Import services
import { authService } from './src/services/authService';
import { themeService } from './src/services/themeService';

// Import theme
import { lightTheme, darkTheme } from './src/theme';

// Create navigators
const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

/**
 * Theme Provider Component
 * Manages app theme and provides theme context
 */
const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(lightTheme);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    loadTheme();
  }, []);

  const loadTheme = async () => {
    try {
      const savedTheme = await themeService.getTheme();
      const darkMode = savedTheme === 'dark';
      setIsDark(darkMode);
      setTheme(darkMode ? darkTheme : lightTheme);
    } catch (error) {
      console.error('Failed to load theme:', error);
    }
  };

  const toggleTheme = async () => {
    const newTheme = isDark ? lightTheme : darkTheme;
    setTheme(newTheme);
    setIsDark(!isDark);
    await themeService.setTheme(isDark ? 'light' : 'dark');
  };

  return (
    <PaperProvider theme={theme}>
      {React.cloneElement(children, { theme, isDark, toggleTheme })}
    </PaperProvider>
  );
};

/**
 * Auth Provider Component
 * Manages authentication state
 */
const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    initializeAuth();
  }, []);

  const initializeAuth = async () => {
    try {
      const userData = await authService.getCurrentUser();
      setUser(userData);
    } catch (error) {
      console.error('Failed to initialize auth:', error);
    } finally {
      setLoading(false);
      setInitialized(true);
    }
  };

  const login = async (credentials) => {
    try {
      const userData = await authService.login(credentials);
      setUser(userData);
      return userData;
    } catch (error) {
      throw error;
    }
  };

  const logout = async () => {
    try {
      await authService.logout();
      setUser(null);
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const register = async (userData) => {
    try {
      const newUser = await authService.register(userData);
      setUser(newUser);
      return newUser;
    } catch (error) {
      throw error;
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, initialized, login, logout, register }}>
      {children}
    </AuthContext.Provider>
  );
};

// Auth context
const AuthContext = React.createContext();

/**
 * Tab Navigator for authenticated screens
 */
const TabNavigator = ({ theme }) => {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let Icon;
          
          switch (route.name) {
            case 'Dashboard':
              Icon = focused ? HomeSolid : HomeIcon;
              break;
            case 'Wallet':
              Icon = focused ? WalletSolid : WalletIcon;
              break;
            case 'Groups':
              Icon = focused ? UserGroupSolid : UserGroupIcon;
              break;
            case 'Profile':
              Icon = focused ? UserSolid : UserIcon;
              break;
            default:
              Icon = HomeIcon;
          }

          return <Icon size={size} color={color} />;
        },
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.outline,
          height: 60,
          paddingBottom: 8,
          paddingTop: 8,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '500',
        },
        headerStyle: {
          backgroundColor: theme.colors.surface,
          borderBottomColor: theme.colors.outline,
          borderBottomWidth: 1,
        },
        headerTintColor: theme.colors.onSurface,
        headerTitleStyle: {
          fontWeight: '600',
          fontSize: 18,
        },
      })}
    >
      <Tab.Screen 
        name="Dashboard" 
        component={DashboardScreen}
        options={{ title: 'Home' }}
      />
      <Tab.Screen 
        name="Wallet" 
        component={WalletScreen}
        options={{ title: 'Wallet' }}
      />
      <Tab.Screen 
        name="Groups" 
        component={GroupsScreen}
        options={{ title: 'Groups' }}
      />
      <Tab.Screen 
        name="Profile" 
        component={ProfileScreen}
        options={{ title: 'Profile' }}
      />
    </Tab.Navigator>
  );
};

/**
 * Auth Stack Navigator
 * Handles authentication flow
 */
const AuthStack = ({ theme }) => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: {
          backgroundColor: theme.colors.surface,
        },
        headerTintColor: theme.colors.onSurface,
        headerTitleStyle: {
          fontWeight: '600',
        },
        headerShown: false,
      }}
    >
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
    </Stack.Navigator>
  );
};

/**
 * Main App Stack Navigator
 * Routes between authenticated and unauthenticated screens
 */
const AppStack = ({ theme }) => {
  const { user, loading } = React.useContext(AuthContext);

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={[styles.loadingText, { color: theme.colors.onSurface }]}>
            Loading...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: {
          backgroundColor: theme.colors.surface,
        },
        headerTintColor: theme.colors.onSurface,
        headerTitleStyle: {
          fontWeight: '600',
        },
      }}
    >
      {user ? (
        <>
          <Stack.Screen 
            name="MainTabs" 
            options={{ headerShown: false }}
          >
            {() => <TabNavigator theme={theme} />}
          </Stack.Screen>
          <Stack.Screen 
            name="GroupDetails" 
            component={GroupDetailsScreen}
            options={{ title: 'Group Details' }}
          />
          <Stack.Screen 
            name="CreateGroup" 
            component={CreateGroupScreen}
            options={{ title: 'Create Group' }}
          />
          <Stack.Screen 
            name="Settings" 
            component={SettingsScreen}
            options={{ title: 'Settings' }}
          />
        </>
      ) : (
        <Stack.Screen 
          name="Auth" 
          options={{ headerShown: false }}
        >
          {() => <AuthStack theme={theme} />}
        </Stack.Screen>
      )}
    </Stack.Navigator>
  );
};

/**
 * Main App Component
 */
const App = () => {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ThemeProvider>
          <NavigationContainer>
            <AuthContext.Consumer>
              {({ theme }) => (
                <>
                  <StatusBar 
                    style={Platform.OS === 'ios' ? 'light' : 'auto'}
                    backgroundColor={theme.colors.surface}
                    barStyle={theme.dark ? 'light-content' : 'dark-content'}
                  />
                  <AppStack theme={theme} />
                </>
              )}
            </AuthContext.Consumer>
          </NavigationContainer>
        </ThemeProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    fontWeight: '500',
  },
});

export default App;

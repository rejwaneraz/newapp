import React from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppProvider, useApp } from './src/app-context';
import { ErrorBoundary, IconName } from './src/components/ui';
import { Grab } from './src/native';
import { Home } from './src/screens/Home';
import { Add } from './src/screens/Add';
import { Library } from './src/screens/Library';
import { Settings } from './src/screens/Settings';
import { Creator } from './src/screens/Creator';
import { Viewer } from './src/screens/Viewer';
import { Frames } from './src/screens/Frames';
import { Browser } from './src/screens/Browser';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const ICONS: Record<string, IconName> = { Home: 'home', Add: 'add-circle', Library: 'albums', Settings: 'settings' };

function Tabs() {
  const { c } = useApp();
  return (
    <Tab.Navigator screenOptions={({ route }) => ({
      headerShown: route.name !== 'Home', headerTitle: route.name === 'Add' ? 'Add media' : route.name,
      tabBarActiveTintColor: c.accent, tabBarInactiveTintColor: c.dim,
      tabBarIcon: ({ color, size }) => <Ionicons name={ICONS[route.name]} color={color} size={size} />,
      sceneStyle: { backgroundColor: c.bg },
    })}>
      <Tab.Screen name="Home" component={HomeTab} />
      <Tab.Screen name="Add" component={Add} />
      <Tab.Screen name="Library" component={Library} />
      <Tab.Screen name="Settings" component={Settings} />
    </Tab.Navigator>
  );
}

function HomeTab(props: object) {
  const { c } = useApp();
  const inset = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingTop: inset.top, backgroundColor: c.bg }}><Home {...(props as any)} /></View>;
}

function Root() {
  const { c, isDark } = useApp();
  const base = isDark ? DarkTheme : DefaultTheme;
  return (
    <NavigationContainer theme={{ ...base, colors: { ...base.colors, background: c.bg, card: c.bg, text: c.text, border: c.line, primary: c.accent } }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack.Navigator>
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="Creator" component={Creator} />
        <Stack.Screen name="Viewer" component={Viewer} options={{ title: '' }} />
        <Stack.Screen name="Frames" component={Frames} options={{ title: 'Export frames' }} />
        <Stack.Screen name="Browser" component={Browser} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary onError={(m) => { Grab.log('crash', m).catch(() => {}); }}>
        <AppProvider><Root /></AppProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

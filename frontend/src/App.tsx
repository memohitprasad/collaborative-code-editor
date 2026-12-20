import { BrowserRouter, Routes, Route, useParams, Navigate } from 'react-router-dom';
import { WorkspaceProvider, MyRooms } from './Workspace';
import { Navbar } from './components/common/Navbar';
import { Footer } from './components/common/Footer';
import { CreateRoom } from './components/Room/CreateRoom';
import { JoinRoom } from './components/Room/JoinRoom';
import { Suspense, lazy } from 'react';
import { LoadingSpinner } from './components/common/LoadingSpinner';

const Room = import.meta.env.VITE_BACKEND === 'spring'
  ? lazy(() => import('./components/Room/RoomLayout').then(m => ({ default: m.RoomLayout })))
  : lazy(() => import('./components/Room/SharedRoom'));

function RoomPage() {
  const code = useParams().roomCode?.toUpperCase() || '';
  if (!/^([A-Z0-9]{8}|[A-F0-9]{16})$/.test(code)) return <Navigate to="/" replace />;
  return <Suspense fallback={<div className="m-auto"><LoadingSpinner /></div>}>
    <Room key={code} code={code} />
  </Suspense>;
}

function HomePage() {
  return (
    <div className="flex flex-col items-center justify-center flex-1 px-4 py-12">
      <div className="text-center mb-8">
        <h1 className="text-5xl font-bold text-editor-text mb-4">
          Code<span className="text-editor-accent">Collab</span>
        </h1>
        <p className="text-xl text-gray-400 max-w-lg">
          Create a room, share the link and write code together.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-5 w-full max-w-2xl">
        <div className="bg-editor-sidebar border border-editor-border rounded-xl p-6">
          <CreateRoom />
        </div>
        <div className="bg-editor-sidebar border border-editor-border rounded-xl p-6">
          <JoinRoom />
        </div>
      </div>
      <MyRooms />
    </div>
  );
}

function App() {
  return (
    <BrowserRouter><WorkspaceProvider>
      <div className="flex flex-col h-dvh bg-editor-bg">
        <Routes>
          <Route
            path="/room/:roomCode"
            element={<RoomPage />}
          />
          <Route
            path="*"
            element={
              <>
                <Navbar />
                <main className="flex-1 overflow-auto">
                  <Routes>
                    <Route path="*" element={<HomePage />} />
                  </Routes>
                </main>
                <Footer />
              </>
            }
          />
        </Routes>
      </div>
    </WorkspaceProvider></BrowserRouter>
  );
}

export default App;

import { Toaster } from "sonner";
import Home from "./pages/Home";

export default function App() {
  return (
    <>
      <Home />
      <Toaster position="bottom-center" richColors closeButton />
    </>
  );
}

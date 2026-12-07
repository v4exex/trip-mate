import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Route, Routes } from "react-router-dom"
import "bootstrap/dist/css/bootstrap.min.css"
import "bootstrap-icons/font/bootstrap-icons.css"
import Favorites from "./routes/Favorites.jsx"
import Layout from "./routes/Layout.jsx"
import PlaceDetail from "./routes/PlaceDetail.jsx"
import PlaceList from "./routes/PlaceList.jsx"
import TripDetail from "./routes/TripDetail.jsx"
import TripList from "./routes/TripList.jsx"
import Chat from "./routes/Chat.jsx"
import Plan from "./routes/Plan.jsx"
import Search from "./routes/Search.jsx"

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<PlaceList />} />
          <Route path="/places/:contentid" element={<PlaceDetail />} />
          <Route path="/trips" element={<TripList />} />
          <Route path="/trips/:id" element={<TripDetail />} />
          <Route path="/favorites" element={<Favorites />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/plan" element={<Plan />} />
          <Route path="/search" element={<Search />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>
);

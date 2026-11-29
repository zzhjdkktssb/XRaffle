import { Route, Routes } from "react-router-dom"
import { Layout } from "@/components/Layout.tsx"
import { CreatePage } from "@/pages/CreatePage.tsx"
import { HomePage } from "@/pages/HomePage.tsx"
import { LotteryPage } from "@/pages/LotteryPage.tsx"

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/create" element={<CreatePage />} />
        <Route path="/lottery/:id" element={<LotteryPage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
    </Layout>
  )
}

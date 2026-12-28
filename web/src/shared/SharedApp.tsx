import { Route, Routes } from 'react-router'
import SharedDiagramPage from './SharedDiagramPage'
import SharedPlanPage from './SharedPlanPage'
import SharedShell, { InvalidLink } from './SharedShell'

// 公開リンクの画面の道（設計書 5.19）。入口（App.tsx）が、道が /s/ で始まるときに、後から読み込んで描く。
// 鍵を使う API（/api/me、/api/places など）は呼ばない。どのページも、読み取り専用の形
// - /s/{合言葉}：結線図があれば最初の図へ、無ければ配置図へ、どちらも無ければ「まだ何もありません」
// - /s/{合言葉}/diagrams/{id}、/s/{合言葉}/plan、/s/{合言葉}/plan/{部屋}
export default function SharedApp() {
  return (
    <Routes>
      <Route path="/s/:token" element={<SharedShell />}>
        <Route index element={<SharedDiagramPage />} />
        <Route path="diagrams/:diagramId" element={<SharedDiagramPage />} />
        <Route path="plan" element={<SharedPlanPage />} />
        <Route path="plan/:roomId" element={<SharedPlanPage />} />
        <Route path="*" element={<InvalidLink />} />
      </Route>
      <Route path="*" element={<InvalidLink alone />} />
    </Routes>
  )
}

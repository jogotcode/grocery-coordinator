import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { useSession } from './session.js'
import { AddItem } from './screens/AddItem.js'
import { Item } from './screens/Item.js'
import { Items } from './screens/Items.js'
import { Join, pendingInvitePath } from './screens/Join.js'
import { Members } from './screens/Members.js'
import { Section } from './screens/Section.js'
import { SignIn } from './screens/SignIn.js'
import { SignUp } from './screens/SignUp.js'
import { StartOrJoin } from './screens/StartOrJoin.js'

export function App() {
  const { me, loading } = useSession()
  if (loading) return null

  // Signing up or in ends here too: an invite opened while signed out comes first.
  const guest = (screen: ReactNode) => (me ? <Navigate to={pendingInvitePath() ?? '/'} replace /> : screen)
  const member = (screen: ReactNode) => {
    if (!me) return <Navigate to="/signup" replace />
    return me.household ? screen : <Navigate to="/household" replace />
  }
  const newcomer = (screen: ReactNode) => {
    if (!me) return <Navigate to="/signup" replace />
    return me.household ? <Navigate to="/" replace /> : screen
  }

  return (
    <Routes>
      <Route path="/signup" element={guest(<SignUp />)} />
      <Route path="/signin" element={guest(<SignIn />)} />
      <Route path="/household" element={newcomer(<StartOrJoin />)} />
      <Route path="/join/:code" element={<Join />} />
      <Route path="/" element={member(<Items />)} />
      <Route path="/section/:id" element={member(<Section />)} />
      <Route path="/item/:id" element={member(<Item />)} />
      <Route path="/add" element={member(<AddItem />)} />
      <Route path="/members" element={member(<Members />)} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

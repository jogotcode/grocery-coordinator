import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { NewsAnnouncer } from './components/NewsAnnouncer.js'
import { pendingInvitePath } from './invite.js'
import { sessionWasLost, useSession } from './session.js'
import { AddItem } from './screens/AddItem.js'
import { EditRecipe } from './screens/EditRecipe.js'
import { Item } from './screens/Item.js'
import { Items } from './screens/Items.js'
import { Join } from './screens/Join.js'
import { Members } from './screens/Members.js'
import { Recipe } from './screens/Recipe.js'
import { Recipes } from './screens/Recipes.js'
import { Scan } from './screens/Scan.js'
import { Section } from './screens/Section.js'
import { Shop } from './screens/Shop.js'
import { SignIn } from './screens/SignIn.js'
import { SignUp } from './screens/SignUp.js'
import { StartOrJoin } from './screens/StartOrJoin.js'

/**
 * An invite that is still waiting comes first. A component, so that the invite is read when the
 * route is shown: `App` does not render again on navigation.
 */
function InviteFirst({ children }: { children: ReactNode }) {
  const invite = pendingInvitePath()
  return invite ? <Navigate to={invite} replace /> : children
}

export function App() {
  const { me, loading } = useSession()
  if (loading) return null

  const door = <Navigate to={sessionWasLost() ? '/signin' : '/signup'} replace />
  // Signing up or in ends here too.
  const guest = (screen: ReactNode) => (me ? <InviteFirst><Navigate to="/" replace /></InviteFirst> : screen)
  const member = (screen: ReactNode) => {
    if (!me) return door
    return me.household ? screen : <Navigate to="/household" replace />
  }
  // Also where leaving a household ends up.
  const newcomer = (screen: ReactNode) => {
    if (!me) return door
    return me.household ? <Navigate to="/" replace /> : <InviteFirst>{screen}</InviteFirst>
  }

  return (
    <>
      {me?.household && <NewsAnnouncer />}
      <Routes>
        <Route path="/signup" element={guest(<SignUp />)} />
        <Route path="/signin" element={guest(<SignIn />)} />
        <Route path="/household" element={newcomer(<StartOrJoin />)} />
        <Route path="/join/:code" element={<Join />} />
        <Route path="/" element={member(<Items />)} />
        <Route path="/section/:id" element={member(<Section />)} />
        <Route path="/item/:id" element={member(<Item />)} />
        <Route path="/add" element={member(<AddItem />)} />
        <Route path="/scan" element={member(<Scan />)} />
        <Route path="/shop/:id" element={member(<Shop />)} />
        <Route path="/recipes" element={member(<Recipes />)} />
        <Route path="/recipes/new" element={member(<EditRecipe />)} />
        <Route path="/recipes/:id" element={member(<Recipe />)} />
        <Route path="/recipes/:id/edit" element={member(<EditRecipe />)} />
        <Route path="/members" element={member(<Members />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

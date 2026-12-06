import { lazy, Suspense } from "react";
import { Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import HomePage from "@/pages/Home";
import { Guard, PageLoading, RedirectIfSession, RequireSession } from "./guards";

// Cada tela é um pedaço próprio: o visitante não baixa o código da equipe.
const ApplyPage = lazy(() => import("@/pages/Apply"));
const LoginPage = lazy(() => import("@/pages/Login"));
const NotFoundPage = lazy(() => import("@/pages/NotFound"));
const PrivacyPage = lazy(() => import("@/pages/legal/Privacy"));
const TermsPage = lazy(() => import("@/pages/legal/Terms"));
const ContactPage = lazy(() => import("@/pages/legal/Contact"));
const DashboardPage = lazy(() => import("@/pages/Dashboard"));
const ProfilePage = lazy(() => import("@/pages/Profile"));
const StaffSummaryPage = lazy(() => import("@/pages/staff/Summary"));
const ApplicationsPage = lazy(() => import("@/pages/staff/Applications"));
const ApplicationDetailPage = lazy(() => import("@/pages/staff/ApplicationDetail"));
const EvaluationsPage = lazy(() => import("@/pages/staff/Evaluations"));
const HistoryPage = lazy(() => import("@/pages/staff/History"));
const MembersPage = lazy(() => import("@/pages/mod/Members"));
const NotificationsPage = lazy(() => import("@/pages/staff/Notifications"));
const BanRequestsPage = lazy(() => import("@/pages/mod/BanRequests"));
const PermissionsPage = lazy(() => import("@/pages/mod/Permissions"));
const DivisionsPage = lazy(() => import("@/pages/mod/Divisions"));
const SettingsPage = lazy(() => import("@/pages/mod/Settings"));
const IntegrationsPage = lazy(() => import("@/pages/mod/Integrations"));

export function AppRoutes() {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/privacidade" element={<PrivacyPage />} />
          <Route path="/termos" element={<TermsPage />} />
          <Route path="/contato" element={<ContactPage />} />
          <Route
            path="/recrutamento"
            element={
              <RedirectIfSession>
                <ApplyPage />
              </RedirectIfSession>
            }
          />
          <Route
            path="/login"
            element={
              <RedirectIfSession>
                <LoginPage />
              </RedirectIfSession>
            }
          />

          <Route
            path="/painel"
            element={
              <RequireSession>
                <DashboardPage />
              </RequireSession>
            }
          />
          <Route
            path="/painel/perfil"
            element={
              <RequireSession>
                <ProfilePage />
              </RequireSession>
            }
          />

          <Route
            path="/gestao"
            element={
              <Guard screen="resumo">
                <StaffSummaryPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/notificacoes"
            element={
              <Guard screen="notificacoes">
                <NotificationsPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/inscricoes"
            element={
              <Guard screen="inscricoes">
                <ApplicationsPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/inscricoes/:id"
            element={
              <Guard screen="inscricoes">
                <ApplicationDetailPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/avaliacoes"
            element={
              <Guard screen="avaliacoes">
                <EvaluationsPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/historico"
            element={
              <Guard screen="historico">
                <HistoryPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/membros"
            element={
              <Guard screen="membros">
                <MembersPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/divisoes"
            element={
              <Guard screen="divisoes">
                <DivisionsPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/banimentos"
            element={
              <Guard screen="banimentos">
                <BanRequestsPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/integracoes"
            element={
              <Guard screen="integracoes">
                <IntegrationsPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/permissoes"
            element={
              <Guard screen="permissoes">
                <PermissionsPage />
              </Guard>
            }
          />
          <Route
            path="/gestao/configuracoes"
            element={
              <Guard screen="configuracoes">
                <SettingsPage />
              </Guard>
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

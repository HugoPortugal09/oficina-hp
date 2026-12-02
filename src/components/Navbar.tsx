import React, { useState, useEffect, useRef } from 'react';
import {
  Menu,
  Scan,
  Database,
  Sparkles,
  Plus,
  Wifi,
  WifiOff,
  Sun,
  Moon,
  Smartphone,
  PanelLeftClose,
  PanelLeftOpen,
  User,
  Shield,
  Briefcase,
  Wrench,
  Check,
  ChevronDown,
  LogOut,
  RotateCcw
} from 'lucide-react';
import type { NavigationTab, UserProfile } from '../types';
import { USERS } from '../types';
import { db, STORAGE_KEYS } from '../services/dbService';
import { syncPullFromCloud, syncPushAllToServer, getSyncStatus } from '../services/pocketbaseSync';
import { checkForAppUpdate, subscribeToUpdates, reloadAppWithCacheClear } from '../services/updateService';

interface NavbarProps {
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  onOpenScanner: () => void;
  onToggleSidebar: () => void;
  isSidebarOpen?: boolean;
  onCreateNewService?: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSwitchToMobile?: () => void;
  currentUser: UserProfile;
  onSelectUser: (user: UserProfile) => void;
  users?: UserProfile[];
  onLogout?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onOpenScanner,
  onToggleSidebar,
  isSidebarOpen = true,
  onCreateNewService,
  theme,
  onToggleTheme,
  onSwitchToMobile,
  currentUser,
  onSelectUser,
  users = USERS,
  onLogout
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  const [pbStatus, setPbStatus] = useState<{ connected: boolean; message: string }>({
    connected: false,
    message: 'A verificar...'
  });

  const [isManualSyncing, setIsManualSyncing] = useState(false);

  const checkServerSyncHealth = async () => {
    const localSync = getSyncStatus();
    const localFolhas = db.get<any>(STORAGE_KEYS.FOLHAS_SERVICO).length;
    const localVisitas = db.get<any>(STORAGE_KEYS.VISITAS).length;
    try {
      const res = await fetch(`/api/sync-status?_t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const stats = await res.json();
        const serverFolhas = typeof stats.folhas === 'number' ? stats.folhas : localFolhas;
        const serverVisitas = typeof stats.visitas === 'number' ? stats.visitas : localVisitas;
        const summary = `Servidor: ${serverFolhas} FS · ${serverVisitas} Visitas | Local: ${localFolhas} FS · ${localVisitas} Visitas`;

        if (serverFolhas > localFolhas || serverVisitas > localVisitas) {
          syncPullFromCloud({ force: true }).catch(() => {});
          return {
            connected: false,
            message: `A atualizar diferenças (${summary})`
          };
        }

        if (!localSync.connected || localSync.error) {
          return {
            connected: false,
            message: `${localSync.error || 'Erro ao sincronizar dados com o servidor'} (${summary})`
          };
        }
        return {
          connected: true,
          message: `Sincronizado (${summary})`
        };
      }
      return {
        connected: false,
        message: `Servidor de sincronização respondeu HTTP ${res.status}`
      };
    } catch (err: any) {
      return {
        connected: false,
        message: localSync.error || err?.message || 'Servidor central inacessível'
      };
    }
  };

  const handleManualSync = async () => {
    if (isManualSyncing) return;
    setIsManualSyncing(true);
    try {
      await syncPullFromCloud({ force: true });
      await syncPushAllToServer();
      await syncPullFromCloud({ force: true });
      const res = await checkServerSyncHealth();
      setPbStatus(res);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('oficina_hp_db_changed', { detail: { source: 'manual_sync' } }));
      }
    } catch {
      const res = await checkServerSyncHealth();
      setPbStatus(res);
    } finally {
      setTimeout(() => setIsManualSyncing(false), 600);
    }
  };

  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  useEffect(() => {
    const unsub = subscribeToUpdates(setUpdateAvailable);
    checkForAppUpdate();
    return unsub;
  }, []);

  const handleReloadApp = () => {
    setIsReloading(true);
    setTimeout(() => {
      reloadAppWithCacheClear();
    }, 150);
  };

  useEffect(() => {
    let isMounted = true;
    const check = async () => {
      const res = await checkServerSyncHealth();
      if (isMounted) setPbStatus(res);
    };
    const handleSyncStatusEvent = (ev: any) => {
      const detail = ev?.detail;
      if (!isMounted || !detail) return;
      if (!detail.connected || detail.error) {
        setPbStatus({
          connected: false,
          message: detail.error || 'Falha na sincronização com o servidor'
        });
      } else {
        setPbStatus({
          connected: true,
          message: 'Sincronizado em tempo real com o servidor central'
        });
      }
    };
    check();
    window.addEventListener('oficina_hp_sync_status_changed', handleSyncStatusEvent);
    const interval = setInterval(check, 15000);
    return () => {
      isMounted = false;
      window.removeEventListener('oficina_hp_sync_status_changed', handleSyncStatusEvent);
      clearInterval(interval);
    };
  }, []);

  const titles: Record<NavigationTab, { title: string; subtitle: string }> = {
    dashboard: { title: 'Dashboard Operacional', subtitle: 'Métricas, KPIs e visão geral em tempo real' },
    mapa: { title: 'Mapa de Serviços', subtitle: 'Localização geográfica de clientes com pedidos e intervenções em aberto' },
    oficina: { title: 'Folhas de Serviço', subtitle: 'Registo e acompanhamento técnico de intervenções' },
    kanban: { title: 'Quadro Kanban da Oficina', subtitle: 'Fluxo visual de trabalho e distribuição de tarefas' },
    tarefas: { title: 'Gestão de Tarefas', subtitle: 'Atribuição, prioridades, datas limite e registo de conclusão' },
    propostas: { title: 'Orçamentos & Propostas', subtitle: 'Criação dinâmica de propostas comerciais e orçamentação' },
    empresas: { title: 'Empresas & Estaleiros', subtitle: 'Diretório de empresas parceiras e localizações' },
    clientes: { title: 'Clientes & Contactos', subtitle: 'Lista de contactos, gestores e responsáveis de frota' },
    equipamentos: { title: 'Frotas & Equipamentos', subtitle: 'Registo de viaturas, máquinas e histórico de revisões' },
    pecas: { title: 'Catálogo de Peças & Stock', subtitle: 'Gestão de referências, preços de venda e armazém' },
    'pedidos-pecas': { title: 'Pedidos de Peças', subtitle: 'Requisição e acompanhamento com fornecedores' },
    'guias-envio': { title: 'Guias de Envio', subtitle: 'Guias de transporte de materiais e equipamentos' },
    contratos: { title: 'Contratos de Manutenção', subtitle: 'Avenças preventivas e planos periódicos' },
    'atividade-semanal': { title: 'Atividade Semanal & Produção', subtitle: 'Registo e acompanhamento visual semanal de serviços, peças e tarefas' },
    planeamento: { title: 'Planeamento & Visitas', subtitle: 'Agendamento de folhas de serviço abertas e gestão de visitas aos clientes' },
    automacoes: { title: 'Centro de Automações & Disparos', subtitle: 'Gestão de envios automáticos, relatórios semanais por email e alertas' },
    'tempos-resposta': { title: 'Tempos de Resposta & Imobilização', subtitle: 'Tempo de imobilização em oficina e acompanhamento de requisições' },
    configuracoes: { title: 'Configurações do Sistema', subtitle: 'Dados da oficina, PocketBase, Ollama e cópias de segurança' },
  };

  const currentInfo = titles[activeTab] || { title: 'Oficina HP', subtitle: 'Sistema de Gestão' };

  return (
    <header className="sticky top-0 z-30 w-full bg-slate-950/75 backdrop-blur-xl border-b border-slate-800/80 px-4 sm:px-6 py-2 flex items-center justify-between gap-4">
      {/* Left: Sidebar Toggle Button & Page Title */}
      <div className="flex items-center gap-2.5">
        <button
          onClick={onToggleSidebar}
          title={isSidebarOpen ? 'Ocultar Menu Lateral' : 'Mostrar Menu Lateral'}
          className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-900 border border-transparent hover:border-slate-700 transition-colors flex items-center justify-center"
        >
          {isSidebarOpen ? (
            <PanelLeftClose className="w-5 h-5 text-slate-300" />
          ) : (
            <PanelLeftOpen className="w-5 h-5 text-hp-400 animate-pulse" />
          )}
        </button>

        <div className="flex items-center gap-2.5">
          <h2 className="text-sm sm:text-base font-bold text-white tracking-tight flex items-center gap-2">
            {currentInfo.title}
          </h2>
          <span className="text-[11px] text-slate-400 hidden lg:inline border-l border-slate-700 pl-2.5">
            {currentInfo.subtitle}
          </span>
        </div>
      </div>

      {/* Center/Right: Mobile Mode Button, Theme Toggle, PB Indicator & User Profile */}
      <div className="flex items-center gap-2">
        {/* Mobile Mode Route Switcher Button */}
        {onSwitchToMobile && (
          <button
            onClick={onSwitchToMobile}
            title="Abrir Modo Telemóvel (/mobile)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900/80 border border-slate-700/60 text-slate-300 hover:text-white hover:border-hp-500 transition-colors text-xs font-bold"
          >
            <Smartphone className="w-3.5 h-3.5 text-hp-400" />
            <span className="hidden sm:inline">Modo Telemóvel</span>
          </button>
        )}

        {/* Theme Switcher Button */}
        <button
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
          className="p-1.5 rounded-xl bg-slate-900/80 border border-slate-700/60 text-slate-300 hover:text-white hover:border-hp-500 transition-colors flex items-center justify-center"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-hp-500" />
          )}
        </button>

        {/* Base de Dados Status Badge & Botão de Sincronização entre Computadores */}
        <button
          type="button"
          onClick={handleManualSync}
          disabled={isManualSyncing}
          title={isManualSyncing ? 'A sincronizar dados entre computadores...' : `${pbStatus.message} — Clique para sincronizar agora`}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-mono border backdrop-blur-md transition-all active:scale-95 hover:opacity-90 cursor-pointer ${
            pbStatus.connected
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:border-emerald-400'
              : 'bg-rose-500/15 text-rose-400 border-rose-500/40 hover:border-rose-400'
          }`}
        >
          <Database className={`w-3.5 h-3.5 ${
            isManualSyncing
              ? 'animate-spin text-hp-400'
              : pbStatus.connected
                ? 'text-emerald-400'
                : 'text-rose-400'
          }`} />
          <span className="hidden xl:inline">
            {isManualSyncing
              ? 'A sincronizar...'
              : pbStatus.connected
                ? 'Sincronizado'
                : 'Sem Sincronização'}
          </span>
          <span
            className={`w-2 h-2 rounded-full ${
              isManualSyncing
                ? 'bg-hp-400 animate-ping'
                : pbStatus.connected
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-rose-500 animate-ping'
            }`}
          />
        </button>

        {/* Quick App Reload / Update Button (Ideal para PWA instalada e desktop) */}
        <button
          type="button"
          onClick={handleReloadApp}
          disabled={isReloading}
          title={updateAvailable ? '✨ Nova versão disponível no EasyPanel! Clique para atualizar' : 'Recarregar aplicação e descarregar atualizações mais recentes'}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-mono border backdrop-blur-md transition-all active:scale-95 hover:opacity-90 cursor-pointer ${
            updateAvailable
              ? 'bg-hp-600 text-white border-hp-400 ring-2 ring-hp-400/50 animate-pulse'
              : 'bg-slate-900/80 border-slate-700/60 text-slate-300 hover:text-white hover:border-hp-500'
          }`}
        >
          <RotateCcw className={`w-3.5 h-3.5 ${isReloading ? 'animate-spin text-hp-400' : updateAvailable ? 'text-amber-300 animate-spin' : 'text-slate-400'}`} />
          <span className="hidden xl:inline">
            {updateAvailable ? 'Atualizar App' : 'Recarregar'}
          </span>
          {updateAvailable && (
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
          )}
        </button>


        {/* User Profile Selector Dropdown */}
        <div className="relative" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => setIsUserMenuOpen(prev => !prev)}
            className={`flex items-center gap-2 py-1 px-2.5 rounded-xl border transition-all ${
              currentUser.role === 'administrador'
                ? 'bg-purple-950/40 border-purple-500/40 text-purple-200 hover:border-purple-400'
                : currentUser.role === 'gestor'
                ? 'bg-sky-950/40 border-sky-500/40 text-sky-200 hover:border-sky-400'
                : 'bg-amber-950/40 border-amber-500/40 text-amber-200 hover:border-amber-400'
            }`}
          >
            <div className={`w-6 h-6 rounded-lg flex items-center justify-center font-black text-[10px] text-white shadow-sm ${
              currentUser.role === 'administrador'
                ? 'bg-purple-600'
                : currentUser.role === 'gestor'
                ? 'bg-sky-600'
                : 'bg-amber-600'
            }`}>
              {currentUser.avatar}
            </div>

            <div className="flex flex-col text-left hidden sm:flex">
              <span className="text-[11px] font-bold leading-tight truncate max-w-[130px]">
                {currentUser.nome}
              </span>
              <span className="text-[9px] font-mono opacity-80 uppercase leading-none">
                {currentUser.role === 'administrador'
                  ? '👑 Admin'
                  : currentUser.role === 'gestor'
                  ? '💼 Gestor'
                  : '🔧 Técnico'}
              </span>
            </div>

            <ChevronDown className="w-3.5 h-3.5 opacity-60 ml-0.5" />
          </button>

          {/* User Profile Menu */}
          {isUserMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-72 bg-slate-950 border border-slate-700/80 rounded-2xl shadow-2xl p-3 z-50 animate-in fade-in zoom-in-95 duration-150 space-y-3">
              <div className="flex items-start gap-3 pb-3 border-b border-slate-800">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm text-white shrink-0 shadow-md ${
                  currentUser.role === 'administrador'
                    ? 'bg-purple-600'
                    : currentUser.role === 'gestor'
                    ? 'bg-sky-600'
                    : 'bg-amber-600'
                }`}>
                  {currentUser.avatar}
                </div>

                <div className="flex-1 min-w-0">
                  <h4 className="text-xs font-bold text-white truncate">
                    {currentUser.nome}
                  </h4>
                  <p className="text-[11px] text-slate-400 truncate">
                    {currentUser.email}
                  </p>
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded font-mono uppercase inline-block mt-1 ${
                    currentUser.role === 'administrador'
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                      : currentUser.role === 'gestor'
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  }`}>
                    {currentUser.role}
                  </span>
                </div>
              </div>

              {currentUser.descricao && (
                <div className="text-[11px] text-slate-400 bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                  {currentUser.descricao}
                </div>
              )}

              {/* Switch User List if multiple users exist */}
              {users && users.length > 1 && (
                <div className="pt-2 border-t border-slate-800/80 space-y-1">
                  <p className="text-[10px] uppercase font-mono text-slate-400 font-bold px-1">Alternar Utilizador</p>
                  <div className="space-y-1 max-h-36 overflow-y-auto custom-scrollbar">
                    {users.map(u => {
                      const isSelected = u.id === currentUser.id;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            onSelectUser(u);
                            setIsUserMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between p-1.5 rounded-xl text-xs transition-colors ${
                            isSelected
                              ? 'bg-hp-600/20 text-hp-300 font-bold border border-hp-500/30'
                              : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <div className={`w-5 h-5 rounded-md flex items-center justify-center text-[9px] font-bold text-white shrink-0 ${
                              u.role === 'administrador' ? 'bg-purple-600' : u.role === 'gestor' ? 'bg-sky-600' : 'bg-amber-600'
                            }`}>
                              {u.avatar}
                            </div>
                            <span className="truncate">{u.nome}</span>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-hp-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onLogout();
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500/20 hover:text-rose-300 transition-colors flex items-center justify-center gap-2 text-xs font-bold pt-2 border-t border-slate-800"
                >
                  <LogOut className="w-4 h-4" />
                  Terminar Sessão
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

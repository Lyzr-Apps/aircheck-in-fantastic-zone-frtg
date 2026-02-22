'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import { copyToClipboard } from '@/lib/clipboard'
import { getSchedule, getScheduleLogs, pauseSchedule, resumeSchedule, triggerScheduleNow, cronToHuman } from '@/lib/scheduler'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  FiHome, FiCalendar, FiUsers, FiMail, FiCopy, FiPlus, FiEdit2, FiTrash2,
  FiClock, FiCheck, FiAlertCircle, FiSend, FiMapPin, FiPhone, FiMenu,
  FiX, FiArrowLeft, FiRefreshCw, FiPlay, FiPause, FiList, FiFileText,
  FiChevronRight, FiUser, FiHash, FiCreditCard, FiTruck,
  FiMessageSquare, FiSearch, FiFilter
} from 'react-icons/fi'

// ============================================================================
// Constants
// ============================================================================

const EMAIL_PARSER_AGENT_ID = '699b4e2d99a581580fa6030b'
const MESSAGE_FORMATTER_AGENT_ID = '699b4e3a35710a91572bfd4f'
const SCHEDULE_ID = '699b4e3e399dfadeac384d5c'

const STORAGE_KEYS = {
  reservations: 'aircheck_reservations',
  properties: 'aircheck_properties',
}

// ============================================================================
// Types
// ============================================================================

interface Property {
  id: string
  name: string
  address: string
  whatsappPortaria: string
  notes: string
}

interface Guest {
  name: string
  dateOfBirth: string
  rg: string
  cpf: string
  documentFile?: string
  licensePlate?: string
}

type ReservationStatus = 'aguardando_hospede' | 'dados_recebidos' | 'mensagem_gerada' | 'enviado_portaria'

interface Reservation {
  id: string
  propertyId: string
  propertyName: string
  checkInDate: string
  checkOutDate: string
  numGuests: number
  mainGuestName: string
  guests: Guest[]
  status: ReservationStatus
  formattedMessage?: string
  createdAt: string
}

// ============================================================================
// Utility Functions
// ============================================================================

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9)
}

function formatCPF(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11)
  if (digits.length <= 3) return digits
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`
}

function getStatusConfig(status: ReservationStatus): { label: string; color: string; bgColor: string } {
  switch (status) {
    case 'aguardando_hospede':
      return { label: 'Aguardando Hospede', color: 'text-amber-800', bgColor: 'bg-amber-100 border-amber-300' }
    case 'dados_recebidos':
      return { label: 'Dados Recebidos', color: 'text-blue-800', bgColor: 'bg-blue-100 border-blue-300' }
    case 'mensagem_gerada':
      return { label: 'Mensagem Gerada', color: 'text-green-800', bgColor: 'bg-green-100 border-green-300' }
    case 'enviado_portaria':
      return { label: 'Enviado a Portaria', color: 'text-primary-foreground', bgColor: 'bg-primary' }
    default:
      return { label: status, color: 'text-muted-foreground', bgColor: 'bg-muted' }
  }
}

function isCheckInToday(dateStr: string): boolean {
  if (!dateStr) return false
  const today = new Date()
  const todayStr = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`
  return dateStr === todayStr
}

function loadFromStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const stored = localStorage.getItem(key)
    return stored ? JSON.parse(stored) : fallback
  } catch {
    return fallback
  }
}

function saveToStorage<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(key, JSON.stringify(data))
  } catch {
    // localStorage may be full or unavailable
  }
}

function parseDateStr(d: string): number {
  const parts = d.split('/')
  if (parts.length === 3) return new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0])).getTime()
  return 0
}

// ============================================================================
// Sample Data
// ============================================================================

function buildSampleDate(offsetDays: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return d.toLocaleDateString('pt-BR')
}

const SAMPLE_PROPERTIES: Property[] = [
  { id: 'prop1', name: 'Apartamento Copacabana Vista Mar', address: 'Rua Bolivar, 123 - Copacabana, Rio de Janeiro - RJ', whatsappPortaria: '(21) 99876-5432', notes: 'Portaria 24h. Informar nome do hospede.' },
  { id: 'prop2', name: 'Studio Ipanema Charm', address: 'Rua Visconde de Piraja, 456 - Ipanema, Rio de Janeiro - RJ', whatsappPortaria: '(21) 98765-4321', notes: 'Chave na portaria. Identificar com documento.' },
  { id: 'prop3', name: 'Casa Jardim Botanico', address: 'Rua Jardim Botanico, 789 - Jardim Botanico, Rio de Janeiro - RJ', whatsappPortaria: '(21) 97654-3210', notes: 'Portao com codigo. Enviar codigo ao hospede.' },
]

function buildSampleReservations(): Reservation[] {
  return [
    {
      id: 'res1', propertyId: 'prop1', propertyName: 'Apartamento Copacabana Vista Mar',
      checkInDate: buildSampleDate(0), checkOutDate: buildSampleDate(3),
      numGuests: 2, mainGuestName: 'Carlos Silva',
      guests: [
        { name: 'Carlos Silva', dateOfBirth: '15/03/1985', rg: '12.345.678-9', cpf: '123.456.789-00', licensePlate: 'ABC-1234' },
        { name: 'Ana Silva', dateOfBirth: '22/07/1988', rg: '98.765.432-1', cpf: '987.654.321-00', licensePlate: '' },
      ],
      status: 'dados_recebidos', createdAt: new Date().toISOString(),
    },
    {
      id: 'res2', propertyId: 'prop2', propertyName: 'Studio Ipanema Charm',
      checkInDate: buildSampleDate(2), checkOutDate: buildSampleDate(5),
      numGuests: 1, mainGuestName: 'Maria Oliveira', guests: [],
      status: 'aguardando_hospede', createdAt: new Date().toISOString(),
    },
    {
      id: 'res3', propertyId: 'prop3', propertyName: 'Casa Jardim Botanico',
      checkInDate: buildSampleDate(7), checkOutDate: buildSampleDate(10),
      numGuests: 4, mainGuestName: 'Pedro Santos',
      guests: [
        { name: 'Pedro Santos', dateOfBirth: '01/11/1990', rg: '11.222.333-4', cpf: '111.222.333-44', licensePlate: 'XYZ-9876' },
        { name: 'Lucia Santos', dateOfBirth: '05/04/1992', rg: '55.666.777-8', cpf: '555.666.777-88', licensePlate: '' },
        { name: 'Joao Santos', dateOfBirth: '10/02/2015', rg: '99.000.111-2', cpf: '999.000.111-22', licensePlate: '' },
        { name: 'Clara Santos', dateOfBirth: '20/08/2018', rg: '', cpf: '', licensePlate: '' },
      ],
      status: 'mensagem_gerada',
      formattedMessage: `Prezada Portaria,

Informamos o check-in no imovel Casa Jardim Botanico.

Hospede principal: Pedro Santos
Check-in: ${buildSampleDate(7)}
Check-out: ${buildSampleDate(10)}
Numero de hospedes: 4

Hospedes:
1. Pedro Santos - CPF: 111.222.333-44 - RG: 11.222.333-4 - Placa: XYZ-9876
2. Lucia Santos - CPF: 555.666.777-88 - RG: 55.666.777-8
3. Joao Santos - CPF: 999.000.111-22 - RG: 99.000.111-2
4. Clara Santos

Atenciosamente,
Aircheck`,
      createdAt: new Date().toISOString(),
    },
  ]
}

// ============================================================================
// Markdown Renderer
// ============================================================================

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">{part}</strong>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  )
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### ')) return <h4 key={i} className="font-semibold text-sm mt-3 mb-1">{line.slice(4)}</h4>
        if (line.startsWith('## ')) return <h3 key={i} className="font-semibold text-base mt-3 mb-1">{line.slice(3)}</h3>
        if (line.startsWith('# ')) return <h2 key={i} className="font-bold text-lg mt-4 mb-2">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* ')) return <li key={i} className="ml-4 list-disc text-sm">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line)) return <li key={i} className="ml-4 list-decimal text-sm">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm">{formatInline(line)}</p>
      })}
    </div>
  )
}

// ============================================================================
// ErrorBoundary
// ============================================================================

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Algo deu errado</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button onClick={() => this.setState({ hasError: false, error: '' })} className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm">
              Tentar novamente
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// ============================================================================
// Navigation Items
// ============================================================================

type NavScreen = 'dashboard' | 'nova_reserva' | 'reservas' | 'imoveis' | 'agendamento'

const NAV_ITEMS: { id: NavScreen; label: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: <FiHome size={18} /> },
  { id: 'nova_reserva', label: 'Nova Reserva', icon: <FiMail size={18} /> },
  { id: 'reservas', label: 'Reservas', icon: <FiList size={18} /> },
  { id: 'imoveis', label: 'Imoveis', icon: <FiMapPin size={18} /> },
  { id: 'agendamento', label: 'Agendamento', icon: <FiClock size={18} /> },
]

// ============================================================================
// StatusBadge Component
// ============================================================================

function StatusBadge({ status }: { status: ReservationStatus }) {
  const config = getStatusConfig(status)
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${config.bgColor} ${config.color}`}>
      {status === 'aguardando_hospede' && <FiAlertCircle size={12} />}
      {status === 'dados_recebidos' && <FiCheck size={12} />}
      {status === 'mensagem_gerada' && <FiMessageSquare size={12} />}
      {status === 'enviado_portaria' && <FiSend size={12} />}
      {config.label}
    </span>
  )
}

// ============================================================================
// Dashboard Screen
// ============================================================================

function DashboardScreen({
  reservations,
  onNavigate,
  onSelectReservation,
}: {
  reservations: Reservation[]
  onNavigate: (screen: NavScreen) => void
  onSelectReservation: (id: string) => void
}) {
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [propertyFilter, setPropertyFilter] = useState<string>('all')

  const filtered = Array.isArray(reservations) ? reservations.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false
    if (propertyFilter !== 'all' && r.propertyName !== propertyFilter) return false
    return true
  }) : []

  const sorted = [...filtered].sort((a, b) => parseDateStr(a.checkInDate) - parseDateStr(b.checkInDate))

  const safeReservations = Array.isArray(reservations) ? reservations : []
  const totalCount = safeReservations.length
  const pendingCount = safeReservations.filter(r => r.status === 'aguardando_hospede').length
  const completedCount = safeReservations.filter(r => r.status === 'enviado_portaria').length
  const todayCount = safeReservations.filter(r => isCheckInToday(r.checkInDate)).length

  const uniqueProperties = Array.from(new Set(safeReservations.map(r => r.propertyName)))

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-serif">Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-1">Visao geral das suas reservas e check-ins</p>
        </div>
        <Button onClick={() => onNavigate('nova_reserva')} className="gap-2">
          <FiPlus size={16} /> Nova Reserva
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-primary/10"><FiList size={20} className="text-primary" /></div>
              <div>
                <p className="text-2xl font-bold">{totalCount}</p>
                <p className="text-xs text-muted-foreground">Total</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-100"><FiAlertCircle size={20} className="text-amber-700" /></div>
              <div>
                <p className="text-2xl font-bold">{pendingCount}</p>
                <p className="text-xs text-muted-foreground">Pendentes</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-green-100"><FiCheck size={20} className="text-green-700" /></div>
              <div>
                <p className="text-2xl font-bold">{completedCount}</p>
                <p className="text-xs text-muted-foreground">Concluidas</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-100"><FiCalendar size={20} className="text-blue-700" /></div>
              <div>
                <p className="text-2xl font-bold">{todayCount}</p>
                <p className="text-xs text-muted-foreground">Check-in Hoje</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[220px]">
            <div className="flex items-center gap-2"><FiFilter size={14} /><SelectValue placeholder="Status" /></div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            <SelectItem value="aguardando_hospede">Aguardando Hospede</SelectItem>
            <SelectItem value="dados_recebidos">Dados Recebidos</SelectItem>
            <SelectItem value="mensagem_gerada">Mensagem Gerada</SelectItem>
            <SelectItem value="enviado_portaria">Enviado a Portaria</SelectItem>
          </SelectContent>
        </Select>
        <Select value={propertyFilter} onValueChange={setPropertyFilter}>
          <SelectTrigger className="w-full sm:w-[260px]">
            <div className="flex items-center gap-2"><FiMapPin size={14} /><SelectValue placeholder="Imovel" /></div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os imoveis</SelectItem>
            {uniqueProperties.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {sorted.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <FiCalendar size={48} className="mx-auto text-muted-foreground/40 mb-4" />
            <p className="text-muted-foreground text-sm">Nenhuma reserva encontrada.</p>
            <Button variant="outline" onClick={() => onNavigate('nova_reserva')} className="mt-4 gap-2">
              <FiPlus size={14} /> Criar primeira reserva
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sorted.map(res => (
            <Card key={res.id} className={`cursor-pointer transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 ${isCheckInToday(res.checkInDate) ? 'ring-2 ring-amber-400' : ''}`} onClick={() => onSelectReservation(res.id)}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base font-serif leading-tight">{res.propertyName}</CardTitle>
                  <FiChevronRight size={16} className="text-muted-foreground flex-shrink-0 mt-0.5" />
                </div>
                {isCheckInToday(res.checkInDate) && (
                  <Badge variant="outline" className="w-fit bg-amber-50 text-amber-700 border-amber-300 text-xs">Check-in Hoje</Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5"><FiCalendar size={13} /> {res.checkInDate}</span>
                  <span>-</span>
                  <span>{res.checkOutDate}</span>
                </div>
                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5"><FiUser size={13} /> {res.mainGuestName}</span>
                  <span className="flex items-center gap-1.5"><FiUsers size={13} /> {res.numGuests}</span>
                </div>
                <StatusBadge status={res.status} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

// ============================================================================
// Nova Reserva Screen (Process Email)
// ============================================================================

function NovaReservaScreen({
  properties,
  onCreateReservation,
  onNavigate,
  onSetActiveAgent,
}: {
  properties: Property[]
  onCreateReservation: (reservation: Reservation) => void
  onNavigate: (screen: NavScreen) => void
  onSetActiveAgent: (id: string | null) => void
}) {
  const [emailContent, setEmailContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [parsedData, setParsedData] = useState<{
    property_name: string
    check_in_date: string
    check_out_date: string
    num_guests: string
    guest_name: string
    notes: string
  } | null>(null)
  const [selectedPropertyId, setSelectedPropertyId] = useState('')
  const [success, setSuccess] = useState(false)
  const [createdId, setCreatedId] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)

  const handleParseEmail = useCallback(async () => {
    if (!emailContent.trim()) {
      setError('Cole o conteudo do email de confirmacao.')
      return
    }
    setLoading(true)
    setError('')
    setParsedData(null)
    onSetActiveAgent(EMAIL_PARSER_AGENT_ID)

    try {
      const result = await callAIAgent(emailContent, EMAIL_PARSER_AGENT_ID)
      if (result?.success) {
        const data = result?.response?.result
        setParsedData({
          property_name: data?.property_name ?? '',
          check_in_date: data?.check_in_date ?? '',
          check_out_date: data?.check_out_date ?? '',
          num_guests: data?.num_guests ?? '1',
          guest_name: data?.guest_name ?? '',
          notes: data?.notes ?? '',
        })
        const matchedProp = Array.isArray(properties) ? properties.find(p => p.name.toLowerCase().includes((data?.property_name ?? '').toLowerCase())) : undefined
        if (matchedProp) setSelectedPropertyId(matchedProp.id)
      } else {
        setError('Erro ao processar email. Tente novamente.')
      }
    } catch {
      setError('Erro de conexao. Verifique e tente novamente.')
    }
    onSetActiveAgent(null)
    setLoading(false)
  }, [emailContent, properties, onSetActiveAgent])

  const handleCreateReservation = useCallback(() => {
    if (!parsedData) return
    const numGuests = parseInt(parsedData.num_guests, 10) || 1
    const safeProperties = Array.isArray(properties) ? properties : []
    const selectedProp = safeProperties.find(p => p.id === selectedPropertyId)
    const id = generateId()
    const reservation: Reservation = {
      id,
      propertyId: selectedPropertyId || '',
      propertyName: selectedProp?.name || parsedData.property_name,
      checkInDate: parsedData.check_in_date,
      checkOutDate: parsedData.check_out_date,
      numGuests,
      mainGuestName: parsedData.guest_name,
      guests: [],
      status: 'aguardando_hospede',
      createdAt: new Date().toISOString(),
    }
    onCreateReservation(reservation)
    setCreatedId(id)
    setSuccess(true)
  }, [parsedData, selectedPropertyId, properties, onCreateReservation])

  const handleCopyLink = useCallback(async () => {
    const ok = await copyToClipboard(`#formulario/${createdId}`)
    if (ok) {
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2000)
    }
  }, [createdId])

  if (success) {
    return (
      <div className="max-w-xl mx-auto space-y-6">
        <Card>
          <CardContent className="p-8 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto">
              <FiCheck size={32} className="text-green-600" />
            </div>
            <h2 className="text-xl font-bold font-serif">Reserva Criada com Sucesso!</h2>
            <p className="text-muted-foreground text-sm">O link do formulario de hospede foi gerado.</p>
            <div className="flex items-center gap-2 justify-center bg-secondary p-3 rounded-lg">
              <code className="text-sm font-mono flex-1 text-left truncate">#formulario/{createdId}</code>
              <Button size="sm" variant="outline" onClick={handleCopyLink} className="gap-1.5 flex-shrink-0">
                {copiedLink ? <><FiCheck size={14} /> Copiado!</> : <><FiCopy size={14} /> Copiar</>}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Envie este link ao hospede para que preencha seus dados.</p>
            <div className="flex gap-3 justify-center pt-2">
              <Button variant="outline" onClick={() => { setSuccess(false); setEmailContent(''); setParsedData(null); setError(''); setCopiedLink(false) }}>
                <FiPlus size={14} className="mr-1.5" /> Nova Reserva
              </Button>
              <Button onClick={() => onNavigate('reservas')}>
                <FiList size={14} className="mr-1.5" /> Ver Reservas
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-serif">Nova Reserva</h1>
        <p className="text-muted-foreground text-sm mt-1">Cole o email de confirmacao do Airbnb para extrair os dados automaticamente.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-serif flex items-center gap-2"><FiMail size={18} /> Email de Confirmacao</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Textarea
            placeholder="Cole aqui o conteudo do email de confirmacao do Airbnb..."
            value={emailContent}
            onChange={(e) => setEmailContent(e.target.value)}
            rows={10}
            className="font-mono text-sm"
          />
          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm bg-destructive/10 p-3 rounded-lg">
              <FiAlertCircle size={16} /> {error}
            </div>
          )}
          <Button onClick={handleParseEmail} disabled={loading || !emailContent.trim()} className="w-full gap-2">
            {loading ? <><FiRefreshCw size={16} className="animate-spin" /> Processando...</> : <><FiSearch size={16} /> Processar Email</>}
          </Button>
        </CardContent>
      </Card>

      {parsedData && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-serif flex items-center gap-2"><FiFileText size={18} /> Dados Extraidos</CardTitle>
            <CardDescription>Revise e edite os dados antes de confirmar.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="parsed-property">Nome do Imovel</Label>
                <Input id="parsed-property" value={parsedData.property_name} onChange={(e) => setParsedData(prev => prev ? { ...prev, property_name: e.target.value } : prev)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parsed-guest">Hospede Principal</Label>
                <Input id="parsed-guest" value={parsedData.guest_name} onChange={(e) => setParsedData(prev => prev ? { ...prev, guest_name: e.target.value } : prev)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parsed-checkin">Check-in</Label>
                <Input id="parsed-checkin" value={parsedData.check_in_date} onChange={(e) => setParsedData(prev => prev ? { ...prev, check_in_date: e.target.value } : prev)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parsed-checkout">Check-out</Label>
                <Input id="parsed-checkout" value={parsedData.check_out_date} onChange={(e) => setParsedData(prev => prev ? { ...prev, check_out_date: e.target.value } : prev)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parsed-guests">Numero de Hospedes</Label>
                <Input id="parsed-guests" type="number" min="1" value={parsedData.num_guests} onChange={(e) => setParsedData(prev => prev ? { ...prev, num_guests: e.target.value } : prev)} />
              </div>
              <div className="space-y-1.5">
                <Label>Imovel Cadastrado</Label>
                <Select value={selectedPropertyId} onValueChange={setSelectedPropertyId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecionar imovel..." />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.isArray(properties) && properties.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {parsedData.notes && (
              <div className="space-y-1.5">
                <Label>Observacoes</Label>
                <div className="p-3 bg-secondary rounded-lg text-sm">{renderMarkdown(parsedData.notes)}</div>
              </div>
            )}
            <Separator />
            <Button onClick={handleCreateReservation} className="w-full gap-2">
              <FiCheck size={16} /> Confirmar e Criar Reserva
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ============================================================================
// Reservation Detail Screen
// ============================================================================

function ReservationDetailScreen({
  reservation,
  properties,
  onUpdate,
  onBack,
  onSetActiveAgent,
}: {
  reservation: Reservation
  properties: Property[]
  onUpdate: (updated: Reservation) => void
  onBack: () => void
  onSetActiveAgent: (id: string | null) => void
}) {
  const [messageLoading, setMessageLoading] = useState(false)
  const [error, setError] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [showGuestForm, setShowGuestForm] = useState(false)
  const [guests, setGuests] = useState<Guest[]>(() => {
    if (Array.isArray(reservation.guests) && reservation.guests.length > 0) return reservation.guests
    return Array.from({ length: reservation.numGuests }, () => ({
      name: '', dateOfBirth: '', rg: '', cpf: '', documentFile: '', licensePlate: '',
    }))
  })
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedMsg, setCopiedMsg] = useState(false)

  const safeProperties = Array.isArray(properties) ? properties : []
  const property = safeProperties.find(p => p.id === reservation.propertyId)

  const handleCopyLink = useCallback(async () => {
    const link = `#formulario/${reservation.id}`
    const ok = await copyToClipboard(link)
    if (ok) {
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2000)
    }
  }, [reservation.id])

  const handleCopyMessage = useCallback(async () => {
    if (!reservation.formattedMessage) return
    const ok = await copyToClipboard(reservation.formattedMessage)
    if (ok) {
      setCopiedMsg(true)
      setTimeout(() => setCopiedMsg(false), 2000)
    }
  }, [reservation.formattedMessage])

  const handleGuestSubmit = useCallback(() => {
    const allFilled = guests.every(g => (g.name ?? '').trim() && (g.cpf ?? '').trim())
    if (!allFilled) {
      setError('Preencha pelo menos o nome e CPF de cada hospede.')
      return
    }
    setError('')
    const updated: Reservation = { ...reservation, guests, status: 'dados_recebidos' }
    onUpdate(updated)
    setShowGuestForm(false)
    setStatusMsg('Dados dos hospedes salvos com sucesso!')
    setTimeout(() => setStatusMsg(''), 3000)
  }, [guests, reservation, onUpdate])

  const handleGenerateMessage = useCallback(async () => {
    setMessageLoading(true)
    setError('')
    onSetActiveAgent(MESSAGE_FORMATTER_AGENT_ID)

    const safeGuests = Array.isArray(reservation.guests) ? reservation.guests : []
    const guestDataStr = safeGuests.map((g, i) => {
      let line = `${i + 1}. ${g.name || 'N/A'}`
      if (g.cpf) line += ` - CPF: ${g.cpf}`
      if (g.rg) line += ` - RG: ${g.rg}`
      if (g.dateOfBirth) line += ` - Nascimento: ${g.dateOfBirth}`
      if (g.licensePlate) line += ` - Placa: ${g.licensePlate}`
      return line
    }).join('\n')

    const messageForAgent = `Gerar mensagem para portaria do imovel "${reservation.propertyName}".
Check-in: ${reservation.checkInDate}
Check-out: ${reservation.checkOutDate}
Numero de hospedes: ${reservation.numGuests}
Hospede principal: ${reservation.mainGuestName}
${property?.whatsappPortaria ? `WhatsApp Portaria: ${property.whatsappPortaria}` : ''}
${property?.notes ? `Observacoes do imovel: ${property.notes}` : ''}

Dados dos hospedes:
${guestDataStr}`

    try {
      const result = await callAIAgent(messageForAgent, MESSAGE_FORMATTER_AGENT_ID)
      if (result?.success) {
        const data = result?.response?.result
        const formatted = data?.formatted_message ?? data?.summary ?? ''
        const updated: Reservation = { ...reservation, formattedMessage: formatted, status: 'mensagem_gerada' }
        onUpdate(updated)
        setStatusMsg('Mensagem gerada com sucesso!')
        setTimeout(() => setStatusMsg(''), 3000)
      } else {
        setError('Erro ao gerar mensagem. Tente novamente.')
      }
    } catch {
      setError('Erro de conexao ao gerar mensagem.')
    }
    onSetActiveAgent(null)
    setMessageLoading(false)
  }, [reservation, property, onUpdate, onSetActiveAgent])

  const handleMarkSent = useCallback(() => {
    const updated: Reservation = { ...reservation, status: 'enviado_portaria' }
    onUpdate(updated)
    setStatusMsg('Status atualizado para Enviado a Portaria!')
    setTimeout(() => setStatusMsg(''), 3000)
  }, [reservation, onUpdate])

  const safeResGuests = Array.isArray(reservation.guests) ? reservation.guests : []
  const guestDataComplete = safeResGuests.length > 0 && safeResGuests.every(g => (g.name ?? '').trim() && (g.cpf ?? '').trim())

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Button variant="ghost" onClick={onBack} className="gap-2 -ml-2">
        <FiArrowLeft size={16} /> Voltar
      </Button>

      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-serif">{reservation.propertyName}</h1>
          <div className="flex items-center gap-3 mt-2 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5"><FiCalendar size={14} /> {reservation.checkInDate} - {reservation.checkOutDate}</span>
            <span className="flex items-center gap-1.5"><FiUsers size={14} /> {reservation.numGuests} hospedes</span>
          </div>
        </div>
        <StatusBadge status={reservation.status} />
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 text-green-700 text-sm bg-green-50 border border-green-200 p-3 rounded-lg">
          <FiCheck size={16} /> {statusMsg}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 text-destructive text-sm bg-destructive/10 p-3 rounded-lg">
          <FiAlertCircle size={16} /> {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-serif">Link do Formulario</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 bg-secondary p-3 rounded-lg">
            <code className="text-sm font-mono flex-1 truncate">#formulario/{reservation.id}</code>
            <Button size="sm" variant="outline" onClick={handleCopyLink} className="gap-1.5 flex-shrink-0">
              {copiedLink ? <><FiCheck size={14} /> Copiado!</> : <><FiCopy size={14} /> Copiar</>}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">Envie este link ao hospede para coleta dos dados.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base font-serif">Dados dos Hospedes</CardTitle>
          {!showGuestForm && (
            <Button size="sm" variant="outline" onClick={() => setShowGuestForm(true)} className="gap-1.5">
              <FiEdit2 size={14} /> {guestDataComplete ? 'Editar Dados' : 'Simular Preenchimento'}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {showGuestForm ? (
            <div className="space-y-6">
              <div className="bg-secondary/50 p-3 rounded-lg text-sm space-y-1">
                <p className="font-medium">Imovel: {reservation.propertyName}</p>
                <p>Check-in: {reservation.checkInDate} | Check-out: {reservation.checkOutDate}</p>
              </div>
              {guests.map((guest, idx) => (
                <div key={idx} className="space-y-4 p-4 border rounded-lg bg-card">
                  <h4 className="font-semibold text-sm flex items-center gap-2">
                    <FiUser size={14} /> Hospede {idx + 1}
                    {idx === 0 && <Badge variant="outline" className="text-xs">Principal</Badge>}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Nome Completo *</Label>
                      <Input placeholder="Nome completo" value={guest.name} onChange={(e) => setGuests(prev => prev.map((g, i) => i === idx ? { ...g, name: e.target.value } : g))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Data de Nascimento</Label>
                      <Input type="date" value={guest.dateOfBirth} onChange={(e) => setGuests(prev => prev.map((g, i) => i === idx ? { ...g, dateOfBirth: e.target.value } : g))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">RG</Label>
                      <Input placeholder="00.000.000-0" value={guest.rg} onChange={(e) => setGuests(prev => prev.map((g, i) => i === idx ? { ...g, rg: e.target.value } : g))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">CPF *</Label>
                      <Input placeholder="000.000.000-00" value={guest.cpf} onChange={(e) => setGuests(prev => prev.map((g, i) => i === idx ? { ...g, cpf: formatCPF(e.target.value) } : g))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Placa do Carro (opcional)</Label>
                      <Input placeholder="ABC-0000" value={guest.licensePlate ?? ''} onChange={(e) => setGuests(prev => prev.map((g, i) => i === idx ? { ...g, licensePlate: e.target.value } : g))} />
                    </div>
                  </div>
                </div>
              ))}
              <div className="flex gap-3">
                <Button variant="outline" onClick={() => setShowGuestForm(false)} className="flex-1">Cancelar</Button>
                <Button onClick={handleGuestSubmit} className="flex-1 gap-2"><FiSend size={14} /> Enviar Dados</Button>
              </div>
            </div>
          ) : (
            <div>
              {safeResGuests.length > 0 ? (
                <div className="space-y-3">
                  {safeResGuests.map((g, i) => (
                    <div key={i} className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 bg-secondary/50 rounded-lg text-sm">
                      <div className="flex items-center gap-2 font-medium min-w-[160px]">
                        <FiUser size={14} className="text-muted-foreground" />
                        {g.name || 'Sem nome'}
                        {i === 0 && <Badge variant="outline" className="text-xs">Principal</Badge>}
                      </div>
                      <div className="flex flex-wrap gap-3 text-muted-foreground text-xs">
                        {g.cpf && <span className="flex items-center gap-1"><FiCreditCard size={12} /> {g.cpf}</span>}
                        {g.rg && <span className="flex items-center gap-1"><FiHash size={12} /> {g.rg}</span>}
                        {g.dateOfBirth && <span className="flex items-center gap-1"><FiCalendar size={12} /> {g.dateOfBirth}</span>}
                        {g.licensePlate && <span className="flex items-center gap-1"><FiTruck size={12} /> {g.licensePlate}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-6">
                  <FiUsers size={32} className="mx-auto text-muted-foreground/40 mb-2" />
                  <p className="text-muted-foreground text-sm">Dados dos hospedes pendentes.</p>
                  <p className="text-xs text-muted-foreground mt-1">Envie o link do formulario ou simule o preenchimento.</p>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-serif flex items-center gap-2"><FiMessageSquare size={16} /> Mensagem para Portaria</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {reservation.formattedMessage ? (
            <>
              <div className="bg-[#dcf8c6] rounded-lg p-4 max-w-md shadow-md text-sm whitespace-pre-wrap text-gray-900 leading-relaxed">
                {reservation.formattedMessage}
              </div>
              <div className="flex gap-3 flex-wrap">
                <Button size="sm" variant="outline" onClick={handleCopyMessage} className="gap-1.5">
                  {copiedMsg ? <><FiCheck size={14} /> Copiado!</> : <><FiCopy size={14} /> Copiar Mensagem</>}
                </Button>
                {reservation.status !== 'enviado_portaria' && (
                  <Button size="sm" onClick={handleMarkSent} className="gap-1.5">
                    <FiSend size={14} /> Marcar como Enviado
                  </Button>
                )}
              </div>
              {property?.whatsappPortaria && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <FiPhone size={12} /> WhatsApp Portaria: {property.whatsappPortaria}
                </p>
              )}
            </>
          ) : (
            <div className="text-center py-4 space-y-3">
              <p className="text-muted-foreground text-sm">
                {guestDataComplete ? 'Dados completos. Gere a mensagem para a portaria.' : 'Preencha os dados dos hospedes antes de gerar a mensagem.'}
              </p>
              <Button onClick={handleGenerateMessage} disabled={!guestDataComplete || messageLoading} className="gap-2">
                {messageLoading ? <><FiRefreshCw size={14} className="animate-spin" /> Gerando...</> : <><FiMessageSquare size={14} /> Gerar Mensagem</>}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {reservation.formattedMessage && (
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3 text-sm">
              <FiClock size={16} className="text-muted-foreground" />
              <div>
                <p className="font-medium">Agendamento de Envio</p>
                <p className="text-xs text-muted-foreground">Mensagem agendada para envio automatico as 9h no dia do check-in ({reservation.checkInDate})</p>
              </div>
              <Badge variant="outline" className="ml-auto flex-shrink-0">Agendado</Badge>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ============================================================================
// Reservas List Screen
// ============================================================================

function ReservasScreen({
  reservations,
  onSelectReservation,
}: {
  reservations: Reservation[]
  onSelectReservation: (id: string) => void
}) {
  const [search, setSearch] = useState('')

  const safeReservations = Array.isArray(reservations) ? reservations : []
  const filtered = safeReservations.filter(r => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (r.propertyName ?? '').toLowerCase().includes(q) || (r.mainGuestName ?? '').toLowerCase().includes(q) || (r.checkInDate ?? '').includes(q)
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-serif">Reservas</h1>
        <p className="text-muted-foreground text-sm mt-1">Todas as reservas registradas no sistema.</p>
      </div>

      <div className="relative">
        <FiSearch size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Buscar por imovel, hospede ou data..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <FiSearch size={36} className="mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-muted-foreground text-sm">Nenhuma reserva encontrada.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map(res => (
            <Card key={res.id} className="cursor-pointer transition-all duration-200 hover:shadow-md" onClick={() => onSelectReservation(res.id)}>
              <CardContent className="p-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold font-serif truncate">{res.propertyName}</h3>
                      {isCheckInToday(res.checkInDate) && <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300 text-xs flex-shrink-0">Hoje</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 mt-1.5 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1"><FiUser size={13} /> {res.mainGuestName}</span>
                      <span className="flex items-center gap-1"><FiCalendar size={13} /> {res.checkInDate} - {res.checkOutDate}</span>
                      <span className="flex items-center gap-1"><FiUsers size={13} /> {res.numGuests}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={res.status} />
                    <FiChevronRight size={16} className="text-muted-foreground" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

// ============================================================================
// Imoveis Screen
// ============================================================================

function ImoveisScreen({
  properties,
  onAdd,
  onEdit,
  onDelete,
}: {
  properties: Property[]
  onAdd: (property: Property) => void
  onEdit: (property: Property) => void
  onDelete: (id: string) => void
}) {
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', address: '', whatsappPortaria: '', notes: '' })
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)

  const safeProperties = Array.isArray(properties) ? properties : []

  const handleSubmit = () => {
    if (!form.name.trim() || !form.address.trim()) return
    if (editingId) {
      onEdit({ id: editingId, ...form })
      setEditingId(null)
    } else {
      onAdd({ id: generateId(), ...form })
    }
    setForm({ name: '', address: '', whatsappPortaria: '', notes: '' })
    setShowForm(false)
  }

  const handleEditClick = (p: Property) => {
    setForm({ name: p.name, address: p.address, whatsappPortaria: p.whatsappPortaria, notes: p.notes })
    setEditingId(p.id)
    setShowForm(true)
  }

  const handleCancel = () => {
    setForm({ name: '', address: '', whatsappPortaria: '', notes: '' })
    setEditingId(null)
    setShowForm(false)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold font-serif">Imoveis</h1>
          <p className="text-muted-foreground text-sm mt-1">Gerencie seus imoveis cadastrados.</p>
        </div>
        {!showForm && (
          <Button onClick={() => setShowForm(true)} className="gap-2">
            <FiPlus size={16} /> Novo Imovel
          </Button>
        )}
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-serif">{editingId ? 'Editar Imovel' : 'Novo Imovel'}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Nome do Imovel *</Label>
                <Input placeholder="Ex: Apartamento Copacabana Vista Mar" value={form.name} onChange={(e) => setForm(prev => ({ ...prev, name: e.target.value }))} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Endereco *</Label>
                <Input placeholder="Rua, numero, bairro, cidade" value={form.address} onChange={(e) => setForm(prev => ({ ...prev, address: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>WhatsApp da Portaria</Label>
                <Input placeholder="(00) 00000-0000" value={form.whatsappPortaria} onChange={(e) => setForm(prev => ({ ...prev, whatsappPortaria: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Observacoes</Label>
                <Input placeholder="Informacoes adicionais" value={form.notes} onChange={(e) => setForm(prev => ({ ...prev, notes: e.target.value }))} />
              </div>
            </div>
            <div className="flex gap-3">
              <Button variant="outline" onClick={handleCancel} className="flex-1">Cancelar</Button>
              <Button onClick={handleSubmit} disabled={!form.name.trim() || !form.address.trim()} className="flex-1 gap-2">
                <FiCheck size={14} /> {editingId ? 'Salvar' : 'Cadastrar'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {safeProperties.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <FiMapPin size={48} className="mx-auto text-muted-foreground/40 mb-4" />
            <p className="text-muted-foreground text-sm">Nenhum imovel cadastrado.</p>
            <Button variant="outline" onClick={() => setShowForm(true)} className="mt-4 gap-2">
              <FiPlus size={14} /> Cadastrar Imovel
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {safeProperties.map(p => (
            <Card key={p.id}>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-serif flex items-center gap-2"><FiMapPin size={16} className="text-primary" /> {p.name}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-muted-foreground">{p.address}</p>
                {p.whatsappPortaria && <p className="flex items-center gap-1.5"><FiPhone size={13} className="text-muted-foreground" /> {p.whatsappPortaria}</p>}
                {p.notes && <p className="text-muted-foreground italic text-xs">{p.notes}</p>}
              </CardContent>
              <CardFooter className="gap-2">
                <Button size="sm" variant="outline" onClick={() => handleEditClick(p)} className="gap-1.5">
                  <FiEdit2 size={13} /> Editar
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDeleteConfirm(p.id)} className="gap-1.5 text-destructive hover:text-destructive">
                  <FiTrash2 size={13} /> Excluir
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={deleteConfirm !== null} onOpenChange={(open) => { if (!open) setDeleteConfirm(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusao</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Tem certeza que deseja excluir este imovel? Esta acao nao pode ser desfeita.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={() => { if (deleteConfirm) { onDelete(deleteConfirm); setDeleteConfirm(null) } }}>Excluir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ============================================================================
// Agendamento Screen
// ============================================================================

function AgendamentoScreen() {
  const [schedule, setSchedule] = useState<{
    id: string; is_active: boolean; cron_expression: string; timezone: string;
    next_run_time: string | null; last_run_at: string | null; message: string;
  } | null>(null)
  const [logs, setLogs] = useState<Array<{
    id: string; executed_at: string; success: boolean; payload_message: string;
    error_message: string | null; response_output: string;
  }>>([])
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [error, setError] = useState('')

  const loadScheduleData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const scheduleResult = await getSchedule(SCHEDULE_ID)
      if (scheduleResult?.success && scheduleResult?.schedule) {
        const s = scheduleResult.schedule
        setSchedule({
          id: s?.id ?? SCHEDULE_ID,
          is_active: s?.is_active ?? false,
          cron_expression: s?.cron_expression ?? '0 9 * * *',
          timezone: s?.timezone ?? 'America/Sao_Paulo',
          next_run_time: s?.next_run_time ?? null,
          last_run_at: s?.last_run_at ?? null,
          message: s?.message ?? '',
        })
      }
      const logsResult = await getScheduleLogs(SCHEDULE_ID, { limit: 10 })
      if (logsResult?.success && Array.isArray(logsResult?.executions)) {
        setLogs(logsResult.executions.map((l: Record<string, unknown>) => ({
          id: String(l?.id ?? ''),
          executed_at: String(l?.executed_at ?? ''),
          success: Boolean(l?.success),
          payload_message: String(l?.payload_message ?? ''),
          error_message: l?.error_message ? String(l.error_message) : null,
          response_output: String(l?.response_output ?? ''),
        })))
      }
    } catch {
      setError('Erro ao carregar dados do agendamento.')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    loadScheduleData()
  }, [loadScheduleData])

  const handleToggle = useCallback(async () => {
    if (!schedule) return
    setActionLoading(true)
    setError('')
    try {
      if (schedule.is_active) {
        await pauseSchedule(SCHEDULE_ID)
        setStatusMsg('Agendamento pausado.')
      } else {
        await resumeSchedule(SCHEDULE_ID)
        setStatusMsg('Agendamento retomado.')
      }
      await loadScheduleData()
      setTimeout(() => setStatusMsg(''), 3000)
    } catch {
      setError('Erro ao alterar status do agendamento.')
    }
    setActionLoading(false)
  }, [schedule, loadScheduleData])

  const handleTriggerNow = useCallback(async () => {
    setActionLoading(true)
    setError('')
    try {
      await triggerScheduleNow(SCHEDULE_ID)
      setStatusMsg('Execucao manual disparada com sucesso!')
      setTimeout(() => setStatusMsg(''), 3000)
      setTimeout(() => loadScheduleData(), 2000)
    } catch {
      setError('Erro ao disparar execucao manual.')
    }
    setActionLoading(false)
  }, [loadScheduleData])

  if (loading) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold font-serif">Agendamento</h1>
        <Card>
          <CardContent className="p-8 text-center">
            <FiRefreshCw size={24} className="animate-spin mx-auto text-muted-foreground mb-3" />
            <p className="text-muted-foreground text-sm">Carregando dados do agendamento...</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold font-serif">Agendamento</h1>
          <p className="text-muted-foreground text-sm mt-1">Gerenciamento do envio automatico de mensagens.</p>
        </div>
        <Button variant="outline" size="sm" onClick={loadScheduleData} className="gap-1.5">
          <FiRefreshCw size={14} /> Atualizar
        </Button>
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 text-green-700 text-sm bg-green-50 border border-green-200 p-3 rounded-lg">
          <FiCheck size={16} /> {statusMsg}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 text-destructive text-sm bg-destructive/10 p-3 rounded-lg">
          <FiAlertCircle size={16} /> {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-serif flex items-center gap-2"><FiClock size={18} /> Configuracao do Agendamento</CardTitle>
          <CardDescription>Message Formatter Agent - Envio automatico de mensagens para portaria</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">Frequencia</p>
              <p className="font-medium text-sm">{cronToHuman('0 9 * * *')}</p>
              <p className="text-xs text-muted-foreground font-mono">0 9 * * *</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">Fuso Horario</p>
              <p className="font-medium text-sm">{schedule?.timezone ?? 'America/Sao_Paulo'}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">Proxima Execucao</p>
              <p className="font-medium text-sm">{schedule?.next_run_time ? new Date(schedule.next_run_time).toLocaleString('pt-BR') : 'N/A'}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">Ultima Execucao</p>
              <p className="font-medium text-sm">{schedule?.last_run_at ? new Date(schedule.last_run_at).toLocaleString('pt-BR') : 'Nunca executado'}</p>
            </div>
          </div>

          <Separator />

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              <p className="text-sm font-medium">Status:</p>
              <Badge variant={schedule?.is_active ? 'default' : 'secondary'} className="gap-1.5">
                {schedule?.is_active ? <><FiPlay size={12} /> Ativo</> : <><FiPause size={12} /> Pausado</>}
              </Badge>
            </div>
            <div className="flex gap-3">
              <Button size="sm" variant="outline" onClick={handleToggle} disabled={actionLoading} className="gap-1.5">
                {schedule?.is_active ? <><FiPause size={14} /> Pausar</> : <><FiPlay size={14} /> Retomar</>}
              </Button>
              <Button size="sm" onClick={handleTriggerNow} disabled={actionLoading} className="gap-1.5">
                {actionLoading ? <FiRefreshCw size={14} className="animate-spin" /> : <FiPlay size={14} />} Executar Agora
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-serif flex items-center gap-2"><FiFileText size={18} /> Historico de Execucoes</CardTitle>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <div className="text-center py-6">
              <FiFileText size={32} className="mx-auto text-muted-foreground/40 mb-2" />
              <p className="text-muted-foreground text-sm">Nenhuma execucao registrada ainda.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {logs.map(log => (
                <div key={log.id} className="flex items-start gap-3 p-3 bg-secondary/50 rounded-lg text-sm">
                  <div className={`mt-0.5 p-1 rounded-full ${log.success ? 'bg-green-100' : 'bg-red-100'}`}>
                    {log.success ? <FiCheck size={12} className="text-green-600" /> : <FiAlertCircle size={12} className="text-red-600" />}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{log.success ? 'Sucesso' : 'Erro'}</span>
                      <span className="text-xs text-muted-foreground">{log.executed_at ? new Date(log.executed_at).toLocaleString('pt-BR') : ''}</span>
                    </div>
                    {log.error_message && <p className="text-destructive text-xs">{log.error_message}</p>}
                    {log.payload_message && <p className="text-muted-foreground text-xs truncate">{log.payload_message}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ============================================================================
// Agent Info Component
// ============================================================================

function AgentInfoPanel({ activeAgentId }: { activeAgentId: string | null }) {
  const agents = [
    { id: EMAIL_PARSER_AGENT_ID, name: 'Email Parser Agent', purpose: 'Extrai dados de reserva de emails do Airbnb' },
    { id: MESSAGE_FORMATTER_AGENT_ID, name: 'Message Formatter Agent', purpose: 'Formata mensagens para envio a portaria via WhatsApp' },
  ]

  return (
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Agentes de IA</CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-3 space-y-2">
        {agents.map(agent => (
          <div key={agent.id} className={`flex items-center gap-2.5 p-2 rounded-md text-xs transition-colors ${activeAgentId === agent.id ? 'bg-primary/10 border border-primary/20' : ''}`}>
            <div className={`w-2 h-2 rounded-full flex-shrink-0 ${activeAgentId === agent.id ? 'bg-green-500 animate-pulse' : 'bg-muted-foreground/30'}`} />
            <div className="min-w-0">
              <p className="font-medium truncate">{agent.name}</p>
              <p className="text-muted-foreground truncate">{agent.purpose}</p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

// ============================================================================
// Main Page Component
// ============================================================================

export default function Page() {
  const [currentScreen, setCurrentScreen] = useState<NavScreen>('dashboard')
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sampleMode, setSampleMode] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)

  const [reservations, setReservations] = useState<Reservation[]>([])
  const [properties, setProperties] = useState<Property[]>([])
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setReservations(loadFromStorage<Reservation[]>(STORAGE_KEYS.reservations, []))
    setProperties(loadFromStorage<Property[]>(STORAGE_KEYS.properties, []))
    setMounted(true)
  }, [])

  useEffect(() => {
    if (mounted) saveToStorage(STORAGE_KEYS.reservations, reservations)
  }, [reservations, mounted])

  useEffect(() => {
    if (mounted) saveToStorage(STORAGE_KEYS.properties, properties)
  }, [properties, mounted])

  useEffect(() => {
    if (!mounted) return
    if (sampleMode) {
      if (reservations.length === 0) setReservations(buildSampleReservations())
      if (properties.length === 0) setProperties(SAMPLE_PROPERTIES)
    }
  }, [sampleMode, mounted, reservations.length, properties.length])

  const displayReservations = sampleMode && reservations.length === 0 ? buildSampleReservations() : reservations
  const displayProperties = sampleMode && properties.length === 0 ? SAMPLE_PROPERTIES : properties

  const handleNavigate = useCallback((screen: NavScreen) => {
    setCurrentScreen(screen)
    setSelectedReservationId(null)
    setSidebarOpen(false)
  }, [])

  const handleSelectReservation = useCallback((id: string) => {
    setSelectedReservationId(id)
    setCurrentScreen('reservas')
    setSidebarOpen(false)
  }, [])

  const handleCreateReservation = useCallback((reservation: Reservation) => {
    setReservations(prev => [...prev, reservation])
  }, [])

  const handleUpdateReservation = useCallback((updated: Reservation) => {
    setReservations(prev => prev.map(r => r.id === updated.id ? updated : r))
  }, [])

  const handleAddProperty = useCallback((property: Property) => {
    setProperties(prev => [...prev, property])
  }, [])

  const handleEditProperty = useCallback((property: Property) => {
    setProperties(prev => prev.map(p => p.id === property.id ? property : p))
  }, [])

  const handleDeleteProperty = useCallback((id: string) => {
    setProperties(prev => prev.filter(p => p.id !== id))
  }, [])

  const selectedReservation = Array.isArray(displayReservations) ? displayReservations.find(r => r.id === selectedReservationId) : undefined

  const renderContent = () => {
    if (currentScreen === 'reservas' && selectedReservation) {
      return (
        <ReservationDetailScreen
          reservation={selectedReservation}
          properties={displayProperties}
          onUpdate={handleUpdateReservation}
          onBack={() => setSelectedReservationId(null)}
          onSetActiveAgent={setActiveAgentId}
        />
      )
    }

    switch (currentScreen) {
      case 'dashboard':
        return (
          <DashboardScreen
            reservations={displayReservations}
            onNavigate={handleNavigate}
            onSelectReservation={handleSelectReservation}
          />
        )
      case 'nova_reserva':
        return (
          <NovaReservaScreen
            properties={displayProperties}
            onCreateReservation={handleCreateReservation}
            onNavigate={handleNavigate}
            onSetActiveAgent={setActiveAgentId}
          />
        )
      case 'reservas':
        return (
          <ReservasScreen
            reservations={displayReservations}
            onSelectReservation={handleSelectReservation}
          />
        )
      case 'imoveis':
        return (
          <ImoveisScreen
            properties={displayProperties}
            onAdd={handleAddProperty}
            onEdit={handleEditProperty}
            onDelete={handleDeleteProperty}
          />
        )
      case 'agendamento':
        return <AgendamentoScreen />
      default:
        return null
    }
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-background text-foreground font-serif">
        {/* Mobile Header */}
        <div className="lg:hidden flex items-center justify-between p-4 border-b bg-card">
          <Button variant="ghost" size="sm" onClick={() => setSidebarOpen(!sidebarOpen)}>
            {sidebarOpen ? <FiX size={20} /> : <FiMenu size={20} />}
          </Button>
          <h1 className="font-bold text-lg font-serif">Aircheck</h1>
          <div className="flex items-center gap-2">
            <Label htmlFor="sample-mobile" className="text-xs text-muted-foreground">Exemplo</Label>
            <Switch id="sample-mobile" checked={sampleMode} onCheckedChange={setSampleMode} />
          </div>
        </div>

        <div className="flex">
          {/* Sidebar */}
          <aside className={`fixed inset-y-0 left-0 z-40 w-64 bg-card border-r transform transition-transform duration-300 lg:relative lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
            <div className="flex flex-col h-full">
              <div className="p-6 border-b">
                <h1 className="text-xl font-bold font-serif tracking-wide">Aircheck</h1>
                <p className="text-xs text-muted-foreground mt-0.5">Automacao de Check-in</p>
              </div>

              <ScrollArea className="flex-1 py-4">
                <nav className="px-3 space-y-1">
                  {NAV_ITEMS.map(item => (
                    <button
                      key={item.id}
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${currentScreen === item.id ? 'bg-primary text-primary-foreground' : 'text-foreground/70 hover:bg-secondary hover:text-foreground'}`}
                    >
                      {item.icon}
                      {item.label}
                    </button>
                  ))}
                </nav>
              </ScrollArea>

              <div className="p-4 border-t space-y-4">
                <div className="flex items-center justify-between">
                  <Label htmlFor="sample-toggle" className="text-xs text-muted-foreground">Dados Exemplo</Label>
                  <Switch id="sample-toggle" checked={sampleMode} onCheckedChange={setSampleMode} />
                </div>
                <AgentInfoPanel activeAgentId={activeAgentId} />
              </div>
            </div>
          </aside>

          {/* Overlay for mobile sidebar */}
          {sidebarOpen && (
            <div className="fixed inset-0 bg-black/30 z-30 lg:hidden" onClick={() => setSidebarOpen(false)} />
          )}

          {/* Main Content */}
          <main className="flex-1 min-h-screen">
            <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">
              {renderContent()}
            </div>
          </main>
        </div>
      </div>
    </ErrorBoundary>
  )
}

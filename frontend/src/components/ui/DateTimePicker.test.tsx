import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@/i18n'
import {
  DatePicker,
  DurationPicker,
  HourDurationPicker,
  TimePicker,
} from './DateTimePicker'

describe('DateTimePicker controls', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('renders the date picker with the shared app trigger and dropdown panel', async () => {
    render(<DatePicker label="Datum" value="2026-05-01" onChange={() => {}} />)

    const trigger = screen.getByRole('button', { name: /datum/i })
    expect(trigger).toHaveClass('app-control-trigger')

    await userEvent.click(trigger)

    expect(await screen.findByTestId('picker-panel')).toHaveClass('app-dropdown-panel')
    expect(trigger).toHaveClass('app-control-trigger-open')
  })

  it('renders the time picker as a custom wheel dropdown and toggles it from the trigger', async () => {
    render(<TimePicker label="Cas" value="10:15" onChange={() => {}} />)

    const trigger = screen.getByRole('button', { name: /cas/i })
    expect(trigger).toHaveClass('app-control-trigger')

    await userEvent.click(trigger)
    expect(await screen.findByTestId('picker-panel')).toHaveClass('app-dropdown-panel')

    await userEvent.click(trigger)
    expect(screen.queryByTestId('picker-panel')).not.toBeInTheDocument()
  })

  it('fits the measured time wheel above the trigger and keeps it visible on scroll and resize', async () => {
    vi.stubGlobal('innerWidth', 1280)
    vi.stubGlobal('innerHeight', 720)
    render(<TimePicker label="Time" value="10:30" onChange={vi.fn()} />)
    const trigger = screen.getByRole('button', { name: /Time:/ })
    const bounds = vi.spyOn(trigger, 'getBoundingClientRect')
    bounds.mockReturnValue(new DOMRect(646, 375.5, 180, 58))
    // jsdom has no layout. The wheel fits above, although its 390px estimate does not.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(339)
    await userEvent.click(trigger)
    const panel = screen.getByTestId('picker-panel')
    expect(panel).toHaveAttribute('data-placement', 'top')
    expect(parseFloat(panel.style.top) + 339).toBe(375.5 - 8)

    // Neither side fits after the containing dialog scrolls.
    bounds.mockReturnValue(new DOMRect(646, 325, 180, 58))
    fireEvent.scroll(trigger.parentElement!)
    expect(panel).toHaveAttribute('data-placement', 'bottom')
    expect(parseFloat(panel.style.top) + 339).toBe(720 - 12)

    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('innerHeight', 844)
    bounds.mockReturnValue(new DOMRect(200, 325, 150, 58))
    fireEvent.resize(window)
    expect(panel).toHaveStyle({ top: '391px', left: '78px' })

    vi.stubGlobal('innerHeight', 300)
    bounds.mockReturnValue(new DOMRect(200, 125, 150, 58))
    fireEvent.resize(window)
    expect(panel).toHaveStyle({ top: '12px', maxHeight: '276px', overflowY: 'auto' })
    await userEvent.click(within(panel).getByRole('button'))
    expect(screen.queryByTestId('picker-panel')).not.toBeInTheDocument()
  })

  it('uses the custom trigger for duration pickers too', async () => {
    render(<DurationPicker label="Delka" value={75} onChange={vi.fn()} />)

    const trigger = screen.getByRole('button', { name: /delka/i })
    expect(trigger).toHaveClass('app-control-trigger')

    await userEvent.click(trigger)

    expect(await screen.findByTestId('picker-panel')).toHaveClass('app-dropdown-panel')
  })

  it('uses the custom trigger for hour-duration pickers', async () => {
    render(<HourDurationPicker label="Vraceni" value={24} onChange={vi.fn()} />)

    const trigger = screen.getByRole('button', { name: /vraceni/i })
    expect(trigger).toHaveClass('app-control-trigger')

    await userEvent.click(trigger)

    expect(await screen.findByTestId('picker-panel')).toHaveClass('app-dropdown-panel')
  })

  it('closes an open picker from an outside click', async () => {
    render(<DatePicker label="Datum" value="2026-05-01" onChange={() => {}} />)

    await userEvent.click(screen.getByRole('button', { name: /datum/i }))
    expect(await screen.findByTestId('picker-panel')).toBeInTheDocument()

    await userEvent.click(document.body)
    expect(screen.queryByTestId('picker-panel')).not.toBeInTheDocument()
  })

  it('renders hour-only time picker without a minute column', async () => {
    render(<TimePicker label="Start" value="10:00" onChange={() => {}} hourOnly />)

    await userEvent.click(screen.getByRole('button', { name: /start/i }))

    expect(await screen.findByTestId('time-picker-hours')).toBeInTheDocument()
    expect(screen.queryByTestId('time-picker-minutes')).not.toBeInTheDocument()
  })

  it('writes normalized duration into the hidden form field', () => {
    render(
      <DurationPicker
        label="Delka"
        name="durationMinutes"
        value={95}
        values={[45, 90, 120]}
        onChange={vi.fn()}
      />
    )

    const hiddenInput = document.querySelector('input[name="durationMinutes"]') as HTMLInputElement
    expect(hiddenInput.value).toBe('45')
  })
})

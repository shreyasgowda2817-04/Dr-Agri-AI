import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import FarmCalculators, {
  convertLandArea,
  GUNTAS_PER_ACRE,
  SQFT_PER_ACRE,
  SQM_PER_ACRE,
} from '../pages/public/FarmCalculators.jsx';

describe('Indian Agricultural Calculators Suite', () => {
  it('enforces exact Karnataka Acre-Gunta-SqFt-SqM conversion ratios', () => {
    const oneAcre = convertLandArea(1, 'acre');
    expect(oneAcre.guntas).toBeCloseTo(GUNTAS_PER_ACRE, 6); // 40
    expect(oneAcre.sqft).toBeCloseTo(SQFT_PER_ACRE, 6); // 43560
    expect(oneAcre.sqm).toBeCloseTo(SQM_PER_ACRE, 4); // 4046.8564

    const fortyGuntas = convertLandArea(40, 'gunta');
    expect(fortyGuntas.acres).toBeCloseTo(1, 6);

    expect(convertLandArea(-5, 'acre')).toBeNull();
  });

  it('switches calculators interactively and outputs accurate profit & break-even metrics', () => {
    render(
      <MemoryRouter initialEntries={['/en/farm-calculators']}>
        <FarmCalculators forcedLang="en" />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(
      /Free Agricultural Calculators for Indian Farmers/i
    );
    expect(screen.getByTestId('calculator-primary-result').textContent).toMatch(
      /1 Acres = 40 Guntas/
    );

    // Switch to Profit & Revenue calculator
    fireEvent.click(screen.getByRole('button', { name: /Profit & Revenue/i }));
    // Default inputs: 36 q * ₹2200 = ₹79,200; cost ₹34,000 + transport ₹3,200 = ₹37,200; Net Profit = ₹42,000
    expect(screen.getByTestId('calculator-primary-result').textContent).toMatch(/Net Profit: ₹42,000/);

    // Switch to Break-Even Price calculator
    fireEvent.click(screen.getByRole('button', { name: /Break-Even Price/i }));
    // Default inputs: ₹45,000 / 25 q = ₹1,800 / quintal
    expect(screen.getByTestId('calculator-primary-result').textContent).toMatch(/₹1,800 \/ quintal minimum/);
  });

  it('renders localized Kannada and Hindi calculator interfaces accurately', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/kn/farm-calculators']}>
        <FarmCalculators forcedLang="kn" />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/ರೈತರಿಗಾಗಿ ಉಚಿತ ಕೃಷಿ/i);
    expect(screen.getByText(/ಕರ್ನಾಟಕದಲ್ಲಿ 1 ಎಕರೆಗೆ ಎಷ್ಟು ಗುಂಟೆಗಳು/i)).toBeTruthy();
    unmount();

    render(
      <MemoryRouter initialEntries={['/hi/farm-calculators']}>
        <FarmCalculators forcedLang="hi" />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/भारतीय किसानों के लिए मुफ्त कृषि कैलकुलेटर/i);
    expect(screen.getByText(/1 एकड़ में कितने गुंठा/i)).toBeTruthy();
  });
});

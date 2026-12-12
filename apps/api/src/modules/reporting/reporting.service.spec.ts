import { describe, expect, it } from 'vitest';
import { escapeCsvCell } from './reporting.service';

describe('ReportingService — Non-régression M4 (Anti-CSV Injection)', () => {
  it('neutralise les formules Excel (=, +, -, @) et double les guillemets', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(escapeCsvCell('+22370000000')).toBe(`"'+22370000000"`);
    expect(escapeCsvCell('-100')).toBe(`"'-100"`);
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe(`"'@SUM(A1:A2)"`);
    expect(escapeCsvCell('Moussa Coulibaly')).toBe(`"Moussa Coulibaly"`);
  });
});

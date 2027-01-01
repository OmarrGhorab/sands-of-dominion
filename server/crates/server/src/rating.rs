//! Glicko-2 (Glickman, 2013). Every match is its own rating period.
use std::f64::consts::PI;

const SCALE: f64 = 173.7178;
/// How much volatility may change. Low, because one surprising match says little.
const TAU: f64 = 0.5;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rating {
    pub rating: f64,
    pub deviation: f64,
    pub volatility: f64,
}

/// What happened against one opponent.
#[derive(Clone, Copy, Debug)]
pub struct Result {
    pub opponent: Rating,
    /// 1 for a victory, 0.5 for a draw and 0 for a defeat.
    pub score: f64,
    /// How much the result says, above 0. The paper knows only whole games, which are 1.
    pub weight: f64,
}

impl Default for Rating {
    fn default() -> Self {
        Self {
            rating: 1500.0,
            deviation: 350.0,
            volatility: 0.06,
        }
    }
}

impl Rating {
    /// A team plays like its average member, and is as uncertain as they are together.
    pub fn team(members: &[Self]) -> Self {
        let count = members.len().max(1) as f64;
        Self {
            rating: members.iter().map(|m| m.rating).sum::<f64>() / count,
            deviation: (members.iter().map(|m| m.deviation.powi(2)).sum::<f64>() / count).sqrt(),
            volatility: Self::default().volatility,
        }
    }

    /// A new season keeps half of what was learned.
    pub fn next_season(self) -> Self {
        Self {
            rating: (self.rating + 1500.0) / 2.0,
            deviation: (self.deviation + 100.0).min(350.0),
            ..self
        }
    }

    pub fn update(self, results: &[Result]) -> Self {
        if results.is_empty() {
            return self;
        }
        let mu = (self.rating - 1500.0) / SCALE;
        let phi = self.deviation / SCALE;
        let (mut information, mut surprise) = (0.0, 0.0);
        for Result { opponent, score, weight } in results {
            let other = opponent.deviation / SCALE;
            let g = 1.0 / (1.0 + 3.0 * other.powi(2) / PI.powi(2)).sqrt();
            let expected = 1.0 / (1.0 + (-g * (mu - (opponent.rating - 1500.0) / SCALE)).exp());
            information += weight * g.powi(2) * expected * (1.0 - expected);
            surprise += weight * g * (score - expected);
        }
        let variance = 1.0 / information;
        let delta = variance * surprise;
        let volatility = self.new_volatility(phi, variance, delta);
        let widened = (phi.powi(2) + volatility.powi(2)).sqrt();
        let phi = 1.0 / (1.0 / widened.powi(2) + 1.0 / variance).sqrt();
        Self {
            rating: (mu + phi.powi(2) * surprise) * SCALE + 1500.0,
            deviation: phi * SCALE,
            volatility,
        }
    }

    /// Step 5 of the paper: the Illinois algorithm.
    fn new_volatility(self, phi: f64, variance: f64, delta: f64) -> f64 {
        let start = self.volatility.powi(2).ln();
        let f = |x: f64| {
            let e = x.exp();
            let total = phi.powi(2) + variance + e;
            e * (delta.powi(2) - total) / (2.0 * total.powi(2)) - (x - start) / TAU.powi(2)
        };
        let mut low = start;
        let mut high = if delta.powi(2) > phi.powi(2) + variance {
            (delta.powi(2) - phi.powi(2) - variance).ln()
        } else {
            let mut step = 1.0;
            while f(start - step * TAU) < 0.0 {
                step += 1.0;
            }
            start - step * TAU
        };
        let (mut at_low, mut at_high) = (f(low), f(high));
        // Converges in a handful of steps. The cap only guards against numbers that are not finite.
        for _ in 0..100 {
            if (high - low).abs() <= 1e-6 {
                break;
            }
            let middle = low + (low - high) * at_low / (at_high - at_low);
            let at_middle = f(middle);
            if at_middle * at_high <= 0.0 {
                (low, at_low) = (high, at_high);
            } else {
                at_low /= 2.0;
            }
            (high, at_high) = (middle, at_middle);
        }
        (low / 2.0).exp()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player(rating: f64, deviation: f64) -> Rating {
        Rating {
            rating,
            deviation,
            ..Rating::default()
        }
    }

    fn game(opponent: Rating, score: f64) -> Result {
        Result {
            opponent,
            score,
            weight: 1.0,
        }
    }

    #[test]
    fn reproduces_the_example_in_the_paper() {
        let opponents = [
            game(player(1400.0, 30.0), 1.0),
            game(player(1550.0, 100.0), 0.0),
            game(player(1700.0, 300.0), 0.0),
        ];
        let after = player(1500.0, 200.0).update(&opponents);
        assert!((after.rating - 1464.06).abs() < 0.01, "{after:?}");
        assert!((after.deviation - 151.52).abs() < 0.01, "{after:?}");
        assert!((after.volatility - 0.059_99).abs() < 0.000_01, "{after:?}");
    }

    #[test]
    fn an_upset_moves_more_than_an_expected_result() {
        let (weak, strong) = (player(1300.0, 80.0), player(1700.0, 80.0));
        let upset = weak.update(&[game(strong, 1.0)]).rating - weak.rating;
        let expected = strong.update(&[game(weak, 1.0)]).rating - strong.rating;
        assert!(upset > 5.0 * expected && expected > 0.0);
    }

    #[test]
    fn extreme_results_stay_finite() {
        let after = (0..200).fold(player(3500.0, 350.0), |r, _| r.update(&[game(player(100.0, 30.0), 0.0)]));
        assert!(after.rating.is_finite() && after.deviation.is_finite() && after.volatility < 1.0);
    }
}

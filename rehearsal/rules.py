"""彩排共用的得獎資格與剩餘禮物配對規則。"""
from fractions import Fraction


def can_finish(owners, players):
    """每份禮物各配一位非主人的玩家，允許重新安排暫定配對。"""
    if len(owners) != len(players):
        return False
    assigned = {}

    def place(index, seen):
        for player in players:
            if player == owners[index] or player in seen:
                continue
            seen.add(player)
            if player not in assigned or place(assigned[player], seen):
                assigned[player] = index
                return True
        return False

    return all(place(index, set()) for index in range(len(owners)))


def evaluate(price, guesses, owner, remaining_owners, unawarded):
    values = {p: v for p, v in guesses.items() if p != owner}
    average = Fraction(sum(values.values()), len(values)) if values else None
    feasible = {
        p for p in values if p in unawarded and
        can_finish(remaining_owners, set(unawarded) - {p})
    }
    distances = {p: abs(values[p] - price) for p in values if p in unawarded}
    closest = sorted(p for p in distances if distances[p] == min(distances.values()))
    return average, closest, feasible
